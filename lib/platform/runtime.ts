import {
  systemClock,
  type ChartEngine,
  type Clock,
  type ContentSafety,
  type LoreMatcher,
  type ReadingWriter,
  type VisionAdapter,
} from "@/lib/contracts";
import { createAuthService, createFakeSmsSender, loadAuthConfig, resolveSecret, type AuthService, type SmsSender } from "@/lib/auth";
import { createChartEngine } from "@/lib/chart";
import { createCreditLedger, type CreditLedger } from "@/lib/credits";
import { createLoreMatcher } from "@/lib/lore";
import { createReadingWriter } from "@/lib/reading";
import { createVisionAdapter } from "@/lib/vision";
import { describeModelConfig, loadModelConfig, loadPlatformConfig, type ModelConfig, type PlatformConfig } from "./config";
import { createSqliteBudget, withUsageMeter } from "./budget";
import { openBudget, openGuard, type BudgetBreaker, type RequestGuard } from "./guards";
import { createRequestGuard } from "./limits";
import { createLogger, type Logger } from "./log";
import { createErrorReporter, type ErrorReporter } from "./error-report";
import { createModelAdapters, type ModelAdapters } from "./model";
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
 * - live：真实的看图与写作模块，调用中转站。
 * 排盘（lib/chart）与古籍匹配（lib/lore）是确定性代码，三种模式都用真实实现；看图与写作按模式选（见 modules()）。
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
  /** 账号服务；不传就按 AUTH_* 配置建一个。 */
  auth?: AuthService;
  /** 短信发送器；不传就按 SMS_PROVIDER 建（目前只有假实现）。 */
  sms?: SmsSender;
  errors?: ErrorReporter;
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
  auth: AuthService;
  /** 起盘、照片识别、生成解读是否要先登录（账号功能开着且没设 AUTH_REQUIRE_LOGIN=0）。 */
  loginRequired: boolean;
  /** 点数账本；没开（CREDITS_ENABLED=0，或起盘不要求登录）为 null，一切照旧不收点数。 */
  credits: CreditLedger | null;
  /** 站点地址（SITE_URL），账号接口检查请求来源用；没配为 null。 */
  siteUrl: string | null;
  log: Logger;
  /** 错误上报：未预期的服务端错误经它写日志，配置了 ERROR_REPORT_URL 时还会外发。 */
  errors: ErrorReporter;
  clock: Clock;
  /** 清理一次过期记录，返回条数；定时器也调它。 */
  housekeep(): number;
  /** 健康检查：目前只有存储能否读写。 */
  health(): { ok: boolean; checks: { database: "ok" | "fail" } };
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
 * 选择各模块的实现。排盘与古籍匹配是确定性代码，三种模式都用真实实现；
 * 看图与写作按模式选：
 * - live、replay：真实的 lib/vision、lib/reading，分别配 models.vision、models.text
 *   （live 是真模型，replay 是录制的响应）；
 * - mock：lib/platform/mocks 里的假看图与假写作，不调用模型，没有密钥也能跑通整条链路。
 */
function modules(config: ModelConfig, models: ModelAdapters, clock: Clock): Modules {
  const real = config.mode !== "mock";
  return {
    chart: createChartEngine(),
    lore: createLoreMatcher(),
    vision: real ? createVisionAdapter({ model: models.vision, clock, jsonMode: config.visionJsonMode }) : createMockVisionAdapter(),
    writer: real ? createReadingWriter({ model: models.text, clock }) : createMockReadingWriter(),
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

  // 账号表与结果表在同一个库里；测试替换了结果存储（没有库）时，账号用一个自己的内存库
  const authConfig = loadAuthConfig(env);
  const authDb = db ?? openDatabase(":memory:");
  const sms =
    overrides.sms ??
    createFakeSmsSender({ echo: authConfig.sms.fakeEcho, outboxFile: authConfig.sms.fakeOutbox });
  const auth = overrides.auth ?? createAuthService({ db: authDb, config: authConfig, sms, log, clock });

  const loginRequired = auth.enabled && authConfig.requireLogin;
  // 点数记在账号上，所以只在起盘要先登录时才收；账本与账号表在同一个库里
  const credits = platform.credits && loginRequired ? createCreditLedger({ db: authDb, secret: resolveSecret(authDb, authConfig), clock, log }) : null;

  const rawModels = overrides.models ?? createModelAdapters(config, { log, fetch: overrides.fetch });
  // 模型调用计入每日预算；live 以外的模式没有真实花费，不计量
  const models: ModelAdapters =
    config.mode === "live" && !overrides.models
      ? { text: withUsageMeter(rawModels.text, budget, () => clock.now()), vision: withUsageMeter(rawModels.vision, budget, () => clock.now()) }
      : rawModels;
  const base = modules(config, models, clock);
  const errors = overrides.errors ?? createErrorReporter({ log, url: platform.errorReportUrl, fetch: overrides.fetch, now: () => clock.now() });

  log.info("runtime.start", {
    ...describeModelConfig(config),
    retentionDays: platform.retentionDays,
    dailyTokenBudget: platform.dailyTokenBudget,
    authMethods: authConfig.methods,
    smsProvider: authConfig.methods.length > 0 ? authConfig.sms.provider : null,
    credits: credits !== null,
    // 只记接收端的主机名：完整地址可能带令牌
    errorReportHost: platform.errorReportUrl ? new URL(platform.errorReportUrl).host : null,
  });
  if (authConfig.methods.length > 0 && authConfig.sms.provider === "fake" && !authConfig.sms.fakeEcho && !authConfig.sms.fakeOutbox) {
    log.warn("sms.fake_silent", {
      hint: `短信通道是假实现且没有开启回显，获取验证码会失败；本机调试设 SMS_FAKE_ECHO=1${authConfig.requireLogin ? "（起盘要先登录，不设就起不了盘）" : ""}`,
    });
  }
  // 生产构建也要能在本机零配置跑起来，所以下面几项只提醒、不拒绝启动
  if (env.NODE_ENV === "production") {
    if (config.mode === "mock" && !env.MODEL_MODE?.trim()) {
      log.warn("model.mock_implicit", { hint: "没有配置模型，看图与解读都是内置假模块的结果；接真实模型设 LLM_BASE_URL、LLM_API_KEY、LLM_MODEL，本来就要用假模型设 MODEL_MODE=mock" });
    }
    if (authConfig.methods.length > 0 && authConfig.secret === null) {
      log.warn("auth.secret_in_db", { hint: "没设 AUTH_SECRET，会话密钥自动生成并和账号数据存在同一个库里；对外提供服务前要显式设置" });
    }
    if (authConfig.siteUrl === null) {
      log.warn("site.url_missing", { hint: "没设 SITE_URL，分享链接与二维码的域名取自请求头" });
    }
  }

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
    credits: credits ?? undefined,
    generationLockMs: overrides.generationLockMs,
    retentionDays: platform.retentionDays,
  });

  const housekeep = (): number => {
    try {
      const n = orchestrator.purgeExpired();
      // 账号侧：过期的验证码与会话、两天前的防刷事件（不计入返回值：返回值是过期的结果记录数）
      const authRows = auth.housekeep(clock.now());
      const releasedHolds = credits?.releaseStale() ?? 0;
      if (n > 0 || authRows > 0 || releasedHolds > 0) log.info("housekeeping.purged", { removed: n, authRows, releasedHolds });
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
  const health = (): ReturnType<Runtime["health"]> => {
    try {
      store.ping?.();
      return { ok: true, checks: { database: "ok" } };
    } catch (e) {
      log.error("health.database_failed", { reason: e instanceof Error ? e.name : "unknown" });
      return { ok: false, checks: { database: "fail" } };
    }
  };
  const close = () => {
    clearInterval(timer);
    store.close();
  };
  return { config, platform, orchestrator, models, store, guard, budget, auth, loginRequired, credits, siteUrl: authConfig.siteUrl, log, errors, clock, housekeep, health, close };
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
