import {
  systemClock,
  type ChartEngine,
  type Clock,
  type ContentSafety,
  type LoreMatcher,
  type ReadingWriter,
  type VisionAdapter,
} from "@/lib/contracts";
import { createChartEngine } from "@/lib/chart";
import { describeModelConfig, loadModelConfig, loadPlatformConfig, type ModelConfig, type PlatformConfig } from "./config";
import { createSqliteBudget, withUsageMeter } from "./budget";
import { openBudget, openGuard, type BudgetBreaker, type RequestGuard } from "./guards";
import { createRequestGuard } from "./limits";
import { createLogger, type Logger } from "./log";
import { createModelAdapters, type ModelAdapters } from "./model";
import { createMockLoreMatcher } from "./mocks/lore";
import { createMockVisionAdapter } from "./mocks/vision";
import { createMockReadingWriter } from "./mocks/writer";
import { createOrchestrator, type Orchestrator } from "./orchestrator";
import { createContentSafety, extraWordsFromEnv } from "./safety";
import { openDatabase } from "./sqlite";
import { createSqliteStore } from "./sqlite-store";
import type { ReadingStore } from "./store";

/**
 * 运行时装配：按配置把各模块接到编排层。路由只通过 getRuntime() 取编排器。
 *
 * 模式（MODEL_MODE）：
 * - mock：没有密钥也能跑通整条链路，看图与写作用假实现，模型用脚本化假模型；
 * - replay：回放录制的模型响应，真实的看图与写作模块配假模型，CI 用；
 * - live：真实调用中转站。
 * 排盘（lib/chart，T3）是确定性代码，三种模式都用真实实现；古籍匹配、看图、写作器在 T4、T5 合并前先用简化版（见 modules()）。
 */

export interface RuntimeOverrides {
  env?: Record<string, string | undefined>;
  clock?: Clock;
  log?: Logger;
  store?: ReadingStore;
  chart?: ChartEngine;
  vision?: VisionAdapter;
  lore?: LoreMatcher;
  writer?: ReadingWriter;
  safety?: ContentSafety;
  guard?: RequestGuard;
  budget?: BudgetBreaker;
  models?: ModelAdapters;
  fetch?: typeof fetch;
  /** 同一条记录的解读锁多久后视为陈旧（毫秒），测试用。 */
  generationLockMs?: number;
  /** false 时不启动过期清理定时器（测试用）。 */
  housekeeping?: boolean;
}

export interface Runtime {
  config: ModelConfig;
  platform: PlatformConfig;
  orchestrator: Orchestrator;
  models: ModelAdapters;
  store: ReadingStore;
  guard: RequestGuard;
  budget: BudgetBreaker;
  log: Logger;
  clock: Clock;
  /** 清理一次过期记录，返回条数；定时器也调它。 */
  housekeep(): number;
  /** 停定时器、关库。 */
  close(): void;
}

interface Modules {
  chart: ChartEngine;
  vision: VisionAdapter;
  lore: LoreMatcher;
  writer: ReadingWriter;
}

/**
 * 选择各模块的实现。T1-5 在这里把真实模块按模式接进来：排盘已接真实的 lib/chart；
 * lib/vision、lib/lore、lib/reading 合并前用 lib/platform/mocks 里的简化实现。
 */
function modules(): Modules {
  return {
    chart: createChartEngine(),
    vision: createMockVisionAdapter(),
    lore: createMockLoreMatcher(),
    writer: createMockReadingWriter(),
  };
}

export function createRuntime(overrides: RuntimeOverrides = {}): Runtime {
  const env = overrides.env ?? process.env;
  const log = overrides.log ?? createLogger({ level: env.LOG_LEVEL === "debug" ? "debug" : "info" });
  const clock = overrides.clock ?? systemClock;
  const config = loadModelConfig(env);
  const platform = loadPlatformConfig(env);

  // 存储、限流、预算默认都落在同一个 SQLite 文件；测试可以逐项替换
  const db = overrides.store ? null : openDatabase(platform.databasePath);
  const store = overrides.store ?? createSqliteStore(db as NonNullable<typeof db>);
  const guard = overrides.guard ?? (db ? createRequestGuard(db, clock, platform) : openGuard);
  const budget = overrides.budget ?? (db ? createSqliteBudget(db, platform.dailyTokenBudget) : openBudget);

  const rawModels = overrides.models ?? createModelAdapters(config, { log, fetch: overrides.fetch });
  // 模型调用计入每日预算；live 以外的模式没有真实花费，不计量
  const models: ModelAdapters =
    config.mode === "live" && !overrides.models
      ? { text: withUsageMeter(rawModels.text, budget, () => clock.now()), vision: withUsageMeter(rawModels.vision, budget, () => clock.now()) }
      : rawModels;
  const base = modules();

  log.info("runtime.start", { ...describeModelConfig(config), retentionDays: platform.retentionDays, dailyTokenBudget: platform.dailyTokenBudget });

  const orchestrator = createOrchestrator({
    chart: overrides.chart ?? base.chart,
    vision: overrides.vision ?? base.vision,
    lore: overrides.lore ?? base.lore,
    writer: overrides.writer ?? base.writer,
    safety: overrides.safety ?? createContentSafety({ extraWords: extraWordsFromEnv(env) }),
    store,
    clock,
    log,
    guard,
    budget,
    generationLockMs: overrides.generationLockMs,
    retentionDays: platform.retentionDays,
  });

  const housekeep = (): number => {
    try {
      const n = orchestrator.purgeExpired();
      if (n > 0) log.info("housekeeping.purged", { removed: n });
      return n;
    } catch (e) {
      log.error("housekeeping.failed", { message: e instanceof Error ? e.message : String(e) });
      return 0;
    }
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  if (overrides.housekeeping !== false) {
    housekeep();
    timer = setInterval(housekeep, platform.housekeepingIntervalMs);
    timer.unref();
  }
  const close = () => {
    clearInterval(timer);
    store.close();
  };
  return { config, platform, orchestrator, models, store, guard, budget, log, clock, housekeep, close };
}

const GLOBAL_KEY = Symbol.for("maoxiang.runtime");
type GlobalWithRuntime = typeof globalThis & { [GLOBAL_KEY]?: Runtime };

/** 进程内单例（开发模式热更新时挂在 globalThis 上，避免反复建库、反复连模型）。 */
export function getRuntime(): Runtime {
  const g = globalThis as GlobalWithRuntime;
  return (g[GLOBAL_KEY] ??= createRuntime());
}

/** 测试用：丢弃单例。 */
export function resetRuntime(): void {
  const g = globalThis as GlobalWithRuntime;
  g[GLOBAL_KEY]?.close();
  delete g[GLOBAL_KEY];
}

/** 测试用：直接装入一个运行时。 */
export function setRuntime(runtime: Runtime): void {
  (globalThis as GlobalWithRuntime)[GLOBAL_KEY] = runtime;
}
