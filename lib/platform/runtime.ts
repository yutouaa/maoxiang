import {
  systemClock,
  type ChartEngine,
  type Clock,
  type ContentSafety,
  type LoreMatcher,
  type ReadingWriter,
  type VisionAdapter,
} from "@/lib/contracts";
import { describeModelConfig, loadModelConfig, type ModelConfig } from "./config";
import { openBudget, openGuard, type BudgetBreaker, type RequestGuard } from "./guards";
import { createLogger, type Logger } from "./log";
import { createModelAdapters, type ModelAdapters } from "./model";
import { createMockChartEngine } from "./mocks/chart";
import { createMockLoreMatcher } from "./mocks/lore";
import { createMockVisionAdapter } from "./mocks/vision";
import { createMockReadingWriter } from "./mocks/writer";
import { createOrchestrator, type Orchestrator } from "./orchestrator";
import { createContentSafety, extraWordsFromEnv } from "./safety";
import { createMemoryStore, type ReadingStore } from "./store";

/**
 * 运行时装配：按配置把各模块接到编排层。路由只通过 getRuntime() 取编排器。
 *
 * 模式（MODEL_MODE）：
 * - mock：没有密钥也能跑通整条链路，看图与写作用假实现，模型用脚本化假模型；
 * - replay：回放录制的模型响应，真实的看图与写作模块配假模型，CI 用；
 * - live：真实调用中转站。
 * 排盘与古籍匹配是确定性代码，三种模式都用真实实现（T3、T5 合并前先用简化版，见 modules()）。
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
}

export interface Runtime {
  config: ModelConfig;
  orchestrator: Orchestrator;
  models: ModelAdapters;
  store: ReadingStore;
  log: Logger;
  clock: Clock;
}

interface Modules {
  chart: ChartEngine;
  vision: VisionAdapter;
  lore: LoreMatcher;
  writer: ReadingWriter;
}

/**
 * 选择各模块的实现。T1-5 在这里把真实模块（lib/chart、lib/vision、lib/lore、lib/reading）按模式接进来；
 * 目前合并前一律用 lib/platform/mocks 里的简化实现。
 */
function modules(): Modules {
  return {
    chart: createMockChartEngine(),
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
  const models = overrides.models ?? createModelAdapters(config, { log, fetch: overrides.fetch });
  const base = modules();
  const store = overrides.store ?? createMemoryStore();
  const retentionDays = Number(env.RETENTION_DAYS ?? "30");

  log.info("runtime.start", describeModelConfig(config));

  const orchestrator = createOrchestrator({
    chart: overrides.chart ?? base.chart,
    vision: overrides.vision ?? base.vision,
    lore: overrides.lore ?? base.lore,
    writer: overrides.writer ?? base.writer,
    safety: overrides.safety ?? createContentSafety({ extraWords: extraWordsFromEnv(env) }),
    store,
    clock,
    log,
    guard: overrides.guard ?? openGuard,
    budget: overrides.budget ?? openBudget,
    generationLockMs: overrides.generationLockMs,
    retentionDays: Number.isFinite(retentionDays) && retentionDays > 0 ? retentionDays : 30,
  });
  return { config, orchestrator, models, store, log, clock };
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
  g[GLOBAL_KEY]?.store.close();
  delete g[GLOBAL_KEY];
}

/** 测试用：直接装入一个运行时。 */
export function setRuntime(runtime: Runtime): void {
  (globalThis as GlobalWithRuntime)[GLOBAL_KEY] = runtime;
}
