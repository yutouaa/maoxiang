import {
  isModelError,
  type ModelAdapter,
  type ModelError,
  type ModelMode,
  type ModelRequest,
  type ModelResult,
  type ModelStreamEvent,
  type ModelUsage,
} from "@/lib/contracts";
import { ModelCallError } from "./errors";
import { extractJson } from "./util";

/**
 * 脚本化的假模型：测试与 mock 模式用，不联网、不需要密钥。
 * handler 按请求返回文本（或抛 ModelError / 返回 ModelError 对象表示失败）；流式时按 chunkSize 切成多块。
 * T4、T5 的单元测试可以直接用它，不必各写一份。
 */
export type ScriptedResponse = string | ModelError | { text: string; finishReason?: string; usage?: Partial<ModelUsage> };
export type ScriptedHandler = (req: ModelRequest, callIndex: number) => ScriptedResponse | Promise<ScriptedResponse>;

export interface ScriptedModelOptions {
  handler: ScriptedHandler;
  provider?: string;
  model?: string;
  mode?: ModelMode;
  /** 流式时每块的字符数，默认 12。 */
  chunkSize?: number;
}

export interface ScriptedModel extends ModelAdapter {
  /** 已收到的请求（按顺序），测试断言用。 */
  readonly calls: ModelRequest[];
}

const ZERO_USAGE: ModelUsage = { promptTokens: 0, completionTokens: 0, reasoningTokens: 0, totalTokens: 0 };

export function createScriptedModel(opts: ScriptedModelOptions): ScriptedModel {
  const calls: ModelRequest[] = [];
  const chunkSize = Math.max(1, opts.chunkSize ?? 12);

  async function respond(req: ModelRequest): Promise<{ text: string; finishReason: string | null; usage: ModelUsage }> {
    if (req.signal?.aborted) throw new ModelCallError("aborted", "调用方已取消", false);
    const index = calls.length;
    calls.push(req);
    const r = await opts.handler(req, index);
    if (isModelError(r)) throw r;
    const base = typeof r === "string" ? { text: r } : r;
    const text = base.text;
    const finishReason = "finishReason" in base && base.finishReason ? base.finishReason : "stop";
    const usage = { ...ZERO_USAGE, ...("usage" in base ? base.usage : {}) } as ModelUsage;
    if (text.trim() === "") throw new ModelCallError("empty_content", "模型返回内容为空", true, undefined, usage.reasoningTokens, finishReason);
    if (req.json && extractJson(text) === null) throw new ModelCallError("invalid_json", "模型返回的不是合法 JSON", true);
    return { text: req.json ? (extractJson(text) as string) : text, finishReason, usage };
  }

  return {
    calls,
    info: { provider: opts.provider ?? "mock", model: opts.model ?? "mock-model", mode: opts.mode ?? "mock" },
    async complete(req): Promise<ModelResult> {
      const r = await respond(req);
      return { text: r.text, usage: r.usage, model: opts.model ?? "mock-model", finishReason: r.finishReason };
    },
    async *stream(req): AsyncGenerator<ModelStreamEvent> {
      const r = await respond(req);
      const chars = [...r.text];
      for (let i = 0; i < chars.length; i += chunkSize) {
        if (req.signal?.aborted) throw new ModelCallError("aborted", "调用方已取消", false);
        yield { type: "delta", text: chars.slice(i, i + chunkSize).join("") };
      }
      yield { type: "finish", finishReason: r.finishReason };
      yield { type: "usage", usage: r.usage };
    },
  };
}

/**
 * mock 模式的默认文本模型：返回一句固定的占位文字（解读由 mock 写作器直接生成，不走它），
 * 看图请求返回空特征的 JSON。只是让「没有真模型也能跑通整条链路」的兜底，不追求内容。
 */
export function createDefaultMockModel(): ScriptedModel {
  return createScriptedModel({
    handler: (req) => (req.json ? JSON.stringify({}) : "（演示模式的占位文字）"),
  });
}
