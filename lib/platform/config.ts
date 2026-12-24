import { z } from "zod";

/**
 * 配置从环境变量读取并校验（总则 7、13）。地址、密钥、模型名只来自环境变量。
 * - MODEL_MODE：live（真实调用中转站）、mock（内置假模块，无需密钥）、replay（回放录制的模型响应，无需密钥，CI 用）。
 *   未设置时：LLM_BASE_URL、LLM_API_KEY、LLM_MODEL 三个都有就是 live，三个都没有就是 mock，
 *   只有一部分（漏配或变量名拼错）则启动失败：否则站点会悄悄拿假模型的结果给人看。
 * - live 缺必需变量时启动失败并给出清晰提示；mock、replay 不需要任何密钥。
 * - 错误信息只写变量名，不回显变量值。
 */

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`配置有误：\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    this.name = "ConfigError";
  }
}

export const JSON_MODES = ["schema", "object", "prompt"] as const;
export type JsonMode = (typeof JSON_MODES)[number];

export interface ModelEndpointConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** 推理预算：推理型模型的推理 token 计入 max_tokens，适配器在调用方期望的可见输出上限之外再加这么多。 */
  reasoningBudget: number;
  /** none：请求带 reasoning_effort: "none" 关闭推理，不加推理预算；default：用模型默认推理。 */
  reasoning: "none" | "default";
}

export interface ModelConfig {
  mode: "live" | "mock" | "replay";
  /** 文本模型（live 时必有）。 */
  text: ModelEndpointConfig | null;
  /** 看图模型（缺省取文本模型的配置；live 时必有）。 */
  vision: ModelEndpointConfig | null;
  /** 图像输入时约束 JSON 的方式，由 T4 的能力探测结果决定。 */
  visionJsonMode: JsonMode;
  /** 单次非流式调用的超时。 */
  timeoutMs: number;
  /** 流式：首字节超时与相邻两块之间的最长空闲。 */
  streamFirstByteMs: number;
  streamIdleMs: number;
  /** live 时把每次成功的响应录下来（不存请求内容），供 replay 使用。 */
  recordDir: string | null;
  /** replay 的录制目录。 */
  replayDir: string | null;
}

type Env = Record<string, string | undefined>;

const str = (v: string | undefined): string | undefined => {
  const t = v?.trim();
  return t ? t : undefined;
};

function intVar(env: Env, name: string, fallback: number, problems: string[], min = 0, max = 10_000_000): number {
  const raw = str(env[name]);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    problems.push(`${name} 必须是 ${min} 到 ${max} 之间的整数`);
    return fallback;
  }
  return n;
}

function urlVar(env: Env, name: string, problems: string[]): string | undefined {
  const raw = str(env[name]);
  if (raw === undefined) return undefined;
  if (!z.url({ protocol: /^https?$/ }).safeParse(raw).success) {
    problems.push(`${name} 不是合法的 http 或 https 地址`);
    return undefined;
  }
  return raw;
}

export function loadModelConfig(env: Env = process.env): ModelConfig {
  const problems: string[] = [];

  const llmUrl = urlVar(env, "LLM_BASE_URL", problems);
  const llmKey = str(env.LLM_API_KEY);
  const llmModel = str(env.LLM_MODEL);
  const visionUrl = urlVar(env, "VISION_BASE_URL", problems);
  const visionKey = str(env.VISION_API_KEY);
  const visionModel = str(env.VISION_MODEL);

  const explicit = str(env.MODEL_MODE);
  if (explicit !== undefined && !["live", "mock", "replay"].includes(explicit)) {
    problems.push("MODEL_MODE 只能是 live、mock、replay");
  }
  const mode = (["live", "mock", "replay"].includes(explicit ?? "")
    ? explicit
    : llmUrl && llmKey && llmModel
      ? "live"
      : "mock") as ModelConfig["mode"];

  if (explicit === undefined) {
    // 按“写没写”判断，不按“合不合法”：写错的地址已经在上面单独报过
    const given = { LLM_BASE_URL: str(env.LLM_BASE_URL), LLM_API_KEY: llmKey, LLM_MODEL: llmModel };
    const missing = Object.entries(given).flatMap(([name, value]) => (value === undefined ? [name] : []));
    if (missing.length > 0 && missing.length < Object.keys(given).length) {
      problems.push(`模型变量只配了一部分，缺 ${missing.join("、")}；补齐后走真实模型，确实要用内置假模型就设 MODEL_MODE=mock`);
    }
  }

  const jsonModeRaw = str(env.VISION_JSON_MODE) ?? "schema";
  if (!(JSON_MODES as readonly string[]).includes(jsonModeRaw)) problems.push("VISION_JSON_MODE 只能是 schema、object、prompt");

  const reasoningBudget = intVar(env, "LLM_REASONING_BUDGET", 2048, problems, 0, 32_000);
  const visionReasoningBudget = intVar(env, "VISION_REASONING_BUDGET", reasoningBudget, problems, 0, 32_000);
  const reasoningVar = (name: string, fallback: "none" | "default"): "none" | "default" => {
    const raw = str(env[name]);
    if (raw === undefined) return fallback;
    if (raw !== "none" && raw !== "default") {
      problems.push(`${name} 只能是 none 或 default`);
      return fallback;
    }
    return raw;
  };
  // 文本默认用模型自带推理（解读质量优先）；看图默认关推理（T4 实测：看图单次 2 到 3 秒 vs 5 到 7 秒，p95 ≤ 10 s 靠它）
  const textReasoning = reasoningVar("LLM_REASONING", "default");
  const visionReasoning = reasoningVar("VISION_REASONING", "none");
  const timeoutMs = intVar(env, "LLM_TIMEOUT_MS", 60_000, problems, 1000, 600_000);
  const streamFirstByteMs = intVar(env, "LLM_STREAM_FIRST_BYTE_MS", 30_000, problems, 1000, 600_000);
  const streamIdleMs = intVar(env, "LLM_STREAM_IDLE_MS", 30_000, problems, 1000, 600_000);

  let text: ModelEndpointConfig | null = null;
  let vision: ModelEndpointConfig | null = null;

  if (mode === "live") {
    if (!llmUrl) problems.push("live 模式必须设置 LLM_BASE_URL");
    if (!llmKey) problems.push("live 模式必须设置 LLM_API_KEY");
    if (!llmModel) problems.push("live 模式必须设置 LLM_MODEL");
    if (llmUrl && llmKey && llmModel) {
      text = { baseUrl: llmUrl, apiKey: llmKey, model: llmModel, reasoningBudget, reasoning: textReasoning };
      vision = {
        baseUrl: visionUrl ?? llmUrl,
        apiKey: visionKey ?? llmKey,
        model: visionModel ?? llmModel,
        reasoningBudget: visionReasoningBudget,
        reasoning: visionReasoning,
      };
    }
  }

  const recordDir = str(env.MODEL_RECORD_DIR) ?? null;
  const replayDir = str(env.MODEL_REPLAY_DIR) ?? null;
  if (mode === "replay" && !replayDir) problems.push("replay 模式必须设置 MODEL_REPLAY_DIR（录制目录）");
  if (recordDir && mode !== "live") problems.push("MODEL_RECORD_DIR 只在 live 模式下有意义");

  if (problems.length > 0) throw new ConfigError(problems);

  return {
    mode,
    text,
    vision,
    visionJsonMode: jsonModeRaw as JsonMode,
    timeoutMs,
    streamFirstByteMs,
    streamIdleMs,
    recordDir,
    replayDir,
  };
}

/** 日志用的摘要：只含模式、模型名、主机名，不含密钥与完整地址。 */
export function describeModelConfig(c: ModelConfig): Record<string, unknown> {
  const host = (e: ModelEndpointConfig | null) => (e ? new URL(e.baseUrl).host : null);
  return {
    mode: c.mode,
    textModel: c.text?.model ?? null,
    textHost: host(c.text),
    visionModel: c.vision?.model ?? null,
    visionHost: host(c.vision),
    visionJsonMode: c.visionJsonMode,
    recording: c.recordDir !== null,
  };
}


// ---------------------------------------------------------------- 平台配置（落库、限流、预算、留存）

export interface PlatformConfig {
  /** SQLite 文件路径；":memory:" 为内存库（测试用）。 */
  databasePath: string;
  retentionDays: number;
  /** 同一请求方每天（Asia/Shanghai 日历日）各类请求的上限，0 为不限。 */
  dailyLimits: { create: number; photo: number; reading: number; edit: number };
  /** 全局并发上限，0 为不限。 */
  concurrency: { photo: number; reading: number };
  /** 每日模型 token 预算，0 为不限。用尽后解读走规则版、照片质检失败即关闭。 */
  dailyTokenBudget: number;
  /** 生成解读是否收点数；只在起盘要先登录时有效（没有账号就没处扣）。 */
  credits: boolean;
  /** 过期记录清理的间隔（毫秒）。 */
  housekeepingIntervalMs: number;
  /** 错误上报的接收地址（可选）。设置后，未预期的服务端错误会以 JSON POST 过去；不设置则只写日志。 */
  errorReportUrl: string | null;
}

export function loadPlatformConfig(env: Env = process.env): PlatformConfig {
  const problems: string[] = [];
  const creditsRaw = str(env.CREDITS_ENABLED);
  if (creditsRaw !== undefined && !["0", "1"].includes(creditsRaw)) problems.push("CREDITS_ENABLED 只能是 0 或 1");
  const config: PlatformConfig = {
    databasePath: str(env.DATABASE_PATH) ?? ".data/maoxiang.db",
    retentionDays: intVar(env, "RETENTION_DAYS", 180, problems, 1, 365),
    dailyLimits: {
      create: intVar(env, "RATE_DAILY_CREATE", 30, problems, 0, 100_000),
      photo: intVar(env, "RATE_DAILY_PHOTO", 30, problems, 0, 100_000),
      reading: intVar(env, "RATE_DAILY_READING", 20, problems, 0, 100_000),
      edit: intVar(env, "RATE_DAILY_EDIT", 300, problems, 0, 100_000),
    },
    concurrency: {
      photo: intVar(env, "MAX_CONCURRENT_PHOTOS", 4, problems, 0, 1000),
      reading: intVar(env, "MAX_CONCURRENT_READINGS", 8, problems, 0, 1000),
    },
    dailyTokenBudget: intVar(env, "DAILY_TOKEN_BUDGET", 2_000_000, problems, 0, 2_000_000_000),
    credits: creditsRaw !== "0",
    housekeepingIntervalMs: intVar(env, "HOUSEKEEPING_INTERVAL_MS", 3_600_000, problems, 1000, 86_400_000),
    errorReportUrl: urlVar(env, "ERROR_REPORT_URL", problems) ?? null,
  };
  if (problems.length > 0) throw new ConfigError(problems);
  return config;
}
