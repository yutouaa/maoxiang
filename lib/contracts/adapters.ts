import type { ChartJSON } from "./chart";
import type { Clock } from "./common";
import type { StreamEvent } from "./events";
import type { FeaturesJSON } from "./features";
import type { LoreResult } from "./lore";
import type { PetInput } from "./pet";
import type { PublicInput } from "./record";
import type { DegradeReason } from "./reading";

/**
 * 各模块与编排层之间的接口。真实实现在各线程的目录里，T1 在 lib/platform 里接线；
 * 每个模块从 lib/<模块>/index.ts 导出 create<接口名>(deps) 工厂，T1 按 deps 注入。
 * 所有方法的第一个参数或上下文里都带 species，物种数据一律经 getSpeciesPack 取。
 */

export type MaybePromise<T> = T | Promise<T>;

// ---------------------------------------------------------------- 排盘（T3）

export interface ChartEngine {
  /** 纯函数：同一输入重复调用结果逐字节一致；now 由调用方注入。返回的盘面已含 flow。 */
  computeChart(input: PetInput, clock: Clock): MaybePromise<ChartJSON>;
  /** 只重算流年流月（asOf 变化时用）。 */
  computeFlow(chart: ChartJSON, clock: Clock): MaybePromise<ChartJSON["flow"]>;
}

// ---------------------------------------------------------------- 照片（T4）

export interface PhotoInput {
  /** 内存中的图片字节，处理完即丢弃，不落盘、不进日志。 */
  bytes: Uint8Array;
  mimeType: string;
}

export interface VisionAdapter {
  /**
   * 质检加特征抽取，一次返回 FeaturesJSON。
   * - 质检不过：status 为 rejected，quality.reasons 给原因码，features 为空；
   * - 模型自检判定不宜内容、或质检超时：失败即关闭，quality.safe 为 false 或 reasons 含 check_unavailable，status 为 rejected；
   * - JSON 非法或模型不可用：重试一次，再返回 status manual；
   * 不抛业务异常（只在调用方取消时抛 AbortError）。
   */
  analyze(species: string, photo: PhotoInput, opts?: { signal?: AbortSignal }): Promise<FeaturesJSON>;
}

// ---------------------------------------------------------------- 古籍匹配（T5）

export interface LoreMatcher {
  /** 只返回可展示集里的条文；没有条文覆盖的特征不产生命中。 */
  match(species: string, features: FeaturesJSON | null): MaybePromise<LoreResult>;
  /** 特征名与取值是否属于该物种的词表（手改特征时校验）。 */
  isKnownFeatureValue(species: string, feature: string, value: string): MaybePromise<boolean>;
}

// ---------------------------------------------------------------- 解读（T5）

export interface ReadingContext {
  species: string;
  input: PublicInput;
  chart: ChartJSON;
  features: FeaturesJSON | null;
  lore: LoreResult;
  clock: Clock;
  signal?: AbortSignal;
  /**
   * 设置后不调模型：直接发 degraded{reason, fallback:"rules"}，再给出规则版 reading。
   * 编排层在每日预算熔断（budget）时使用。
   */
  rulesOnly?: DegradeReason;
}

/** 写作器能发出的事件子集；lore 与 done、error 由编排层发。 */
export type ReadingEvent = Extract<StreamEvent, { type: "delta" | "reset" | "degraded" | "reading" }>;

export interface ReadingWriter {
  /**
   * 流式生成解读。模型失败、超时、critic 不过时：重试一次，再发 degraded 并给出规则版 reading。
   * 不抛业务异常：任何失败都以 degraded 加 reading（generatedBy=rules）结束。
   * 必须以 reading 事件结束；事件序列须通过 checkEventSequence（lore 与 done 由编排层补）。
   */
  write(ctx: ReadingContext): AsyncIterable<ReadingEvent>;
}

// ---------------------------------------------------------------- 内容安全（T1 提供文本；图片由 VisionAdapter 自检）

export interface SafetyVerdict {
  safe: boolean;
  /** 不安全时的原因码，供日志与统计，不展示给用户。 */
  reasons: string[];
}

export interface ContentSafety {
  /** 检查用户填写的自由文本（目前只有名字）。 */
  checkText(text: string, species: string): MaybePromise<SafetyVerdict>;
}

// ---------------------------------------------------------------- 模型（T1）

export type ModelMode = "live" | "mock" | "replay";

export type ModelContentPart =
  | { type: "text"; text: string }
  /** data URL（data:image/jpeg;base64,...），只在内存里传递。 */
  | { type: "image"; dataUrl: string };

export interface ModelMessage {
  role: "system" | "user" | "assistant";
  content: string | ModelContentPart[];
}

export interface ModelRequest {
  /** 调用目的，如 reading.overview、vision.extract。用于日志、用量统计与 replay 的键，不进模型。 */
  purpose: string;
  messages: ModelMessage[];
  /**
   * 期望的可见输出 token 上限。推理型模型的推理 token 计入 max_tokens，
   * 适配器会在此基础上加上推理预算（环境变量 LLM_REASONING_BUDGET），调用方不用操心。
   */
  maxOutputTokens?: number;
  /**
   * 推理开关：none 关闭推理（请求带 reasoning_effort: "none"，不再加推理预算，看图与短文本明显更快）；
   * default 用模型默认推理。缺省取该端点的环境变量（LLM_REASONING、VISION_REASONING）。
   */
  reasoning?: "none" | "default";
  temperature?: number;
  /** 约束输出 JSON：object 是 json_object；schema 是 json_schema；prompt 是纯提示词（适配器不加 response_format）。 */
  json?: { mode: "object" | "schema" | "prompt"; name?: string; schema?: Record<string, unknown> };
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface ModelUsage {
  promptTokens: number | null;
  completionTokens: number | null;
  reasoningTokens: number | null;
  totalTokens: number | null;
}

export interface ModelResult {
  text: string;
  usage: ModelUsage;
  model: string;
  finishReason: string | null;
}

/**
 * 流式事件顺序：delta*，然后 finish（一次），然后 usage（至多一次，中转站不给时不发）。
 * finish 的 finishReason 为 "length" 表示输出被截断（预算不够）。
 */
export type ModelStreamEvent =
  | { type: "delta"; text: string }
  | { type: "finish"; finishReason: string | null }
  | { type: "usage"; usage: ModelUsage };

export const MODEL_ERROR_CODES = [
  "timeout", // 超时
  "http_error", // 非 2xx（带 status）
  "empty_content", // 内容为空（推理 token 吃光预算也算）
  "stream_interrupted", // 流中途断开
  "invalid_json", // 要求 JSON 但返回不是合法 JSON（complete 在 json 模式下校验）
  "config", // 缺少环境变量或配置不合法
  "rate_limited", // 429
  "not_found", // 模型名不存在（404）
  "aborted", // 调用方取消
] as const;
export type ModelErrorCode = (typeof MODEL_ERROR_CODES)[number];

export class ModelError extends Error {
  /** 品牌标记，原因同 ContractError：跨 chunk 时用 isModelError，不用 instanceof。 */
  readonly isModelError = true as const;
  constructor(
    public readonly code: ModelErrorCode,
    message: string,
    public readonly status?: number,
    /** 失败时已知的推理 token，便于排查「预算被推理吃光」。 */
    public readonly reasoningTokens?: number | null,
  ) {
    super(message);
    this.name = "ModelError";
  }
}

export function isModelError(e: unknown): e is ModelError {
  return (
    typeof e === "object" &&
    e !== null &&
    (e as { isModelError?: unknown }).isModelError === true &&
    typeof (e as { code?: unknown }).code === "string"
  );
}

/**
 * OpenAI 兼容适配器，文本与看图共用同一接口（看图版本只是用 VISION_* 配置、请求里带图片段）。
 * 超时、重试一次、流中断、usage 缺失等由适配器内部处理，调用方只处理 ModelError。
 * 日志只记状态码、耗时、token 用量，不记图片、不记生日、不记密钥。
 */
export interface ModelAdapter {
  readonly info: { provider: string; model: string; mode: ModelMode };
  complete(req: ModelRequest): Promise<ModelResult>;
  stream(req: ModelRequest): AsyncIterable<ModelStreamEvent>;
}
