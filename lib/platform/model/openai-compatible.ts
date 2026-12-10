import {
  ModelError,
  type ModelAdapter,
  type ModelRequest,
  type ModelResult,
  type ModelStreamEvent,
  type ModelUsage,
} from "@/lib/contracts";
import type { ModelEndpointConfig } from "../config";
import { nullLogger, redactString, type Logger } from "../log";
import { ModelCallError, httpStatusError, isRetriable, toModelError } from "./errors";
import { DEFAULT_MAX_OUTPUT_TOKENS, extractJson, normalizeUsage, sleep } from "./util";

/**
 * OpenAI 兼容的 chat completions 适配器（中转站、DeepSeek、通义等）。文本与看图共用，看图只是请求里带图片段、用 VISION_* 配置。
 *
 * 行为（任务书 T1-3）：
 * - 基础地址带不带 /v1 都能拼对；
 * - 超时；失败重试一次（5xx、408、429、超时、网络错误、内容为空、JSON 非法；4xx 与 404 不重试）；
 * - 推理型模型的推理 token 计入 max_tokens：请求的 max_tokens = 调用方期望的可见上限 + 推理预算；
 *   内容为空按失败处理并记录推理 token，且因预算被耗尽（finish=length）而重试时，推理预算翻倍；
 * - 流式：首字节超时、空闲超时、整体超时；流中途断开抛 stream_interrupted；只在没发出任何内容前才会重试；
 * - 日志只记状态码、耗时、token 用量，不记请求内容、图片、密钥。
 *
 * 只依赖全局 fetch，不依赖 SDK：接口面小，行为可由本地假服务完整测试。
 */

export interface OpenAICompatibleOptions {
  provider?: string;
  endpoint: ModelEndpointConfig;
  /** 非流式整体超时，也是流式整体超时的一半。 */
  timeoutMs: number;
  streamFirstByteMs: number;
  streamIdleMs: number;
  /** 失败后额外重试次数，默认 1。 */
  retries?: number;
  retryDelayMs?: number;
  fetch?: typeof fetch;
  log?: Logger;
}

type WireContent = string | ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } })[];

/** 拼出 chat completions 的地址：路径已是 /v1、/v4 这类版本号结尾就直接接，否则补 /v1。 */
export function chatCompletionsUrl(baseUrl: string): string {
  const u = new URL(baseUrl);
  const path = u.pathname.replace(/\/+$/, "");
  u.pathname = /\/v\d+$/.test(path) ? `${path}/chat/completions` : `${path}/v1/chat/completions`;
  u.search = "";
  u.hash = "";
  return u.toString();
}

function wireMessages(req: ModelRequest): { role: string; content: WireContent }[] {
  return req.messages.map((m) => ({
    role: m.role,
    content:
      typeof m.content === "string"
        ? m.content
        : m.content.map((p) => (p.type === "text" ? { type: "text" as const, text: p.text } : { type: "image_url" as const, image_url: { url: p.dataUrl } })),
  }));
}

/** 取出服务端错误说明，脱敏并截短。 */
async function readServerMessage(res: Response): Promise<string | undefined> {
  try {
    const text = await res.text();
    const parsed = JSON.parse(text) as { error?: { message?: unknown; code?: unknown; type?: unknown } | string };
    const e = parsed.error;
    const raw = typeof e === "string" ? e : typeof e?.message === "string" ? e.message : typeof e?.code === "string" ? e.code : undefined;
    return raw ? redactString(raw).slice(0, 160) : undefined;
  } catch {
    return undefined;
  }
}

/** 流式与非流式共用的取消、超时合并：调用方取消优先于超时。 */
class Deadline {
  readonly controller = new AbortController();
  private timedOut = false;
  private callerAborted = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private onCaller: (() => void) | undefined;

  constructor(
    totalMs: number,
    private readonly caller?: AbortSignal,
  ) {
    this.timer = setTimeout(() => {
      this.timedOut = true;
      this.controller.abort();
    }, totalMs);
    if (caller) {
      if (caller.aborted) {
        this.callerAborted = true;
        this.controller.abort();
      } else {
        this.onCaller = () => {
          this.callerAborted = true;
          this.controller.abort();
        };
        caller.addEventListener("abort", this.onCaller, { once: true });
      }
    }
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  /** 把 fetch 或读流时抛出的底层错误翻译成 ModelError。 */
  translate(err: unknown, what: string): ModelError {
    if (this.callerAborted) return new ModelCallError("aborted", "调用方已取消", false);
    if (this.timedOut) return new ModelCallError("timeout", `${what}超时`, true);
    return toModelError(err);
  }

  dispose(): void {
    clearTimeout(this.timer);
    if (this.onCaller) this.caller?.removeEventListener("abort", this.onCaller);
    this.controller.abort();
  }
}

export class OpenAICompatibleAdapter implements ModelAdapter {
  readonly info: ModelAdapter["info"];
  private readonly url: string;
  private readonly doFetch: typeof fetch;
  private readonly log: Logger;
  private readonly retries: number;
  private readonly retryDelayMs: number;

  constructor(private readonly opts: OpenAICompatibleOptions) {
    this.url = chatCompletionsUrl(opts.endpoint.baseUrl);
    this.doFetch = opts.fetch ?? fetch;
    this.log = opts.log ?? nullLogger;
    this.retries = opts.retries ?? 1;
    this.retryDelayMs = opts.retryDelayMs ?? 400;
    this.info = { provider: opts.provider ?? new URL(opts.endpoint.baseUrl).host, model: opts.endpoint.model, mode: "live" };
  }

  // ------------------------------------------------------------ 请求体

  private buildBody(req: ModelRequest, stream: boolean, budgetMultiplier: number): Record<string, unknown> {
    const reasoning = req.reasoning ?? this.opts.endpoint.reasoning;
    const reasoningBudget = reasoning === "none" ? 0 : this.opts.endpoint.reasoningBudget * budgetMultiplier;
    const body: Record<string, unknown> = {
      model: this.opts.endpoint.model,
      messages: wireMessages(req),
      max_tokens: (req.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS) + reasoningBudget,
      stream,
    };
    if (req.temperature !== undefined) body.temperature = req.temperature;
    if (reasoning === "none") body.reasoning_effort = "none";
    if (req.json?.mode === "object") body.response_format = { type: "json_object" };
    if (req.json?.mode === "schema") {
      body.response_format = {
        type: "json_schema",
        json_schema: { name: req.json.name ?? "result", strict: true, schema: req.json.schema ?? { type: "object" } },
      };
    }
    if (stream) body.stream_options = { include_usage: true };
    return body;
  }

  private headers(): Record<string, string> {
    return {
      "content-type": "application/json",
      authorization: `Bearer ${this.opts.endpoint.apiKey}`,
    };
  }

  // ------------------------------------------------------------ 非流式

  async complete(req: ModelRequest): Promise<ModelResult> {
    const started = Date.now();
    let multiplier = 1;
    for (let attempt = 1; ; attempt++) {
      try {
        const result = await this.completeOnce(req, multiplier);
        this.log.info("model.call", { purpose: req.purpose, model: result.model, status: "ok", attempt, ms: Date.now() - started, ...usageFields(result.usage) });
        return result;
      } catch (e) {
        const err = toModelError(e);
        this.log.warn("model.error", {
          purpose: req.purpose,
          code: err.code,
          httpStatus: err.status ?? null,
          attempt,
          ms: Date.now() - started,
          reasoningTokens: err.reasoningTokens ?? null,
          message: err.message,
        });
        if (!isRetriable(err) || attempt > this.retries) throw err;
        if (err instanceof ModelCallError && err.code === "empty_content" && err.finishReason === "length") multiplier = 2;
        await sleep(this.retryDelayMs, req.signal);
      }
    }
  }

  private async completeOnce(req: ModelRequest, multiplier: number): Promise<ModelResult> {
    const deadline = new Deadline(req.timeoutMs ?? this.opts.timeoutMs, req.signal);
    try {
      let res: Response;
      try {
        res = await this.doFetch(this.url, {
          method: "POST",
          headers: this.headers(),
          body: JSON.stringify(this.buildBody(req, false, multiplier)),
          signal: deadline.signal,
        });
      } catch (e) {
        throw deadline.translate(e, "请求模型");
      }
      if (!res.ok) throw httpStatusError(res.status, await readServerMessage(res));

      let payload: unknown;
      try {
        payload = await res.json();
      } catch (e) {
        if (deadline.signal.aborted) throw deadline.translate(e, "读取模型响应");
        throw new ModelCallError("http_error", "模型服务的响应不是合法 JSON", true, res.status);
      }
      return this.parseCompletion(payload, req);
    } finally {
      deadline.dispose();
    }
  }

  private parseCompletion(payload: unknown, req: ModelRequest): ModelResult {
    const p = payload as {
      model?: string;
      choices?: { message?: { content?: unknown }; finish_reason?: string | null }[];
      usage?: unknown;
      error?: { message?: string };
    };
    if (p.error) throw new ModelCallError("http_error", `模型服务返回错误：${redactString(String(p.error.message ?? "未知")).slice(0, 160)}`, true);
    const choice = p.choices?.[0];
    if (!choice) throw new ModelCallError("http_error", "模型服务的响应缺少 choices", true);

    const usage = normalizeUsage(p.usage) ?? emptyUsage();
    const finishReason = choice.finish_reason ?? null;
    const raw = choice.message?.content;
    let text =
      typeof raw === "string"
        ? raw
        : Array.isArray(raw)
          ? raw.map((part) => (typeof part === "object" && part && "text" in part ? String((part as { text: unknown }).text) : "")).join("")
          : "";

    if (text.trim() === "") {
      throw new ModelCallError(
        "empty_content",
        `模型返回内容为空（finish_reason=${finishReason ?? "无"}，推理 token ${usage.reasoningTokens ?? "未知"}），可能是推理耗尽了 max_tokens`,
        true,
        undefined,
        usage.reasoningTokens,
        finishReason,
      );
    }
    if (req.json) {
      const json = extractJson(text);
      if (json === null) throw new ModelCallError("invalid_json", "模型返回的不是合法 JSON", true, undefined, usage.reasoningTokens, finishReason);
      text = json;
    }
    return { text, usage, model: p.model ?? this.opts.endpoint.model, finishReason };
  }

  // ------------------------------------------------------------ 流式

  async *stream(req: ModelRequest): AsyncGenerator<ModelStreamEvent> {
    const started = Date.now();
    let multiplier = 1;
    for (let attempt = 1; ; attempt++) {
      let emitted = false;
      try {
        let usage: ModelUsage | null = null;
        for await (const ev of this.streamOnce(req, multiplier)) {
          if (ev.type === "delta") emitted = true;
          if (ev.type === "usage") usage = ev.usage;
          yield ev;
        }
        this.log.info("model.call", { purpose: req.purpose, model: this.opts.endpoint.model, status: "ok", stream: true, attempt, ms: Date.now() - started, ...usageFields(usage) });
        return;
      } catch (e) {
        const err = toModelError(e);
        this.log.warn("model.error", {
          purpose: req.purpose,
          code: err.code,
          httpStatus: err.status ?? null,
          stream: true,
          emitted,
          attempt,
          ms: Date.now() - started,
          reasoningTokens: err.reasoningTokens ?? null,
          message: err.message,
        });
        // 已经向调用方发出内容就不能悄悄重来了：让调用方决定（通常是 reset 加降级）
        if (emitted || !isRetriable(err) || attempt > this.retries) throw err;
        if (err instanceof ModelCallError && err.code === "empty_content" && err.finishReason === "length") multiplier = 2;
        await sleep(this.retryDelayMs, req.signal);
      }
    }
  }

  private async *streamOnce(req: ModelRequest, multiplier: number): AsyncGenerator<ModelStreamEvent> {
    const overallMs = Math.max(req.timeoutMs ?? this.opts.timeoutMs, 1000) * 2;
    const deadline = new Deadline(overallMs, req.signal);
    let stallTimer: ReturnType<typeof setTimeout> | undefined;
    let stalled = false;
    const armStall = (ms: number) => {
      clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        stalled = true;
        deadline.controller.abort();
      }, ms);
    };
    const translate = (e: unknown, what: string): ModelError =>
      stalled && !req.signal?.aborted
        ? new ModelCallError("timeout", `${what}：长时间没有收到数据`, true)
        : deadline.translate(e, what);

    try {
      armStall(this.opts.streamFirstByteMs);
      let res: Response;
      try {
        res = await this.doFetch(this.url, {
          method: "POST",
          headers: { ...this.headers(), accept: "text/event-stream" },
          body: JSON.stringify(this.buildBody(req, true, multiplier)),
          signal: deadline.signal,
        });
      } catch (e) {
        throw translate(e, "请求模型");
      }
      if (!res.ok) throw httpStatusError(res.status, await readServerMessage(res));
      if (!res.body) throw new ModelCallError("http_error", "模型服务没有返回数据流", true, res.status);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      // 这些变量在内层闭包里赋值，用断言避免 TS 把它们收窄成字面量
      let finishReason = null as string | null;
      let usage = null as ModelUsage | null;
      let sawDone = false as boolean;
      let content = "";
      let emittedAny = false as boolean;

      const handleLine = (line: string): ModelStreamEvent[] => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(":") || !trimmed.startsWith("data:")) return [];
        const data = trimmed.slice(5).trim();
        if (data === "[DONE]") {
          sawDone = true;
          return [];
        }
        let chunk: {
          choices?: { delta?: { content?: unknown }; finish_reason?: string | null }[];
          usage?: unknown;
          error?: { message?: string };
        };
        try {
          chunk = JSON.parse(data);
        } catch {
          return []; // 个别损坏的数据块忽略，不影响整体
        }
        if (chunk.error) throw new ModelCallError("http_error", `模型服务在流中返回错误：${redactString(String(chunk.error.message ?? "未知")).slice(0, 160)}`, true);
        const out: ModelStreamEvent[] = [];
        const u = normalizeUsage(chunk.usage);
        if (u) usage = u;
        const choice = chunk.choices?.[0];
        const piece = choice?.delta?.content;
        if (typeof piece === "string" && piece !== "") {
          content += piece;
          out.push({ type: "delta", text: piece });
        }
        if (choice?.finish_reason) finishReason = choice.finish_reason;
        return out;
      };

      try {
        for (;;) {
          let step: ReadableStreamReadResult<Uint8Array>;
          try {
            step = await reader.read();
          } catch (e) {
            const err = translate(e, "读取模型响应流");
            if (err.code === "timeout" || err.code === "aborted") throw err;
            throw new ModelCallError("stream_interrupted", "模型响应流中途断开", true);
          }
          if (step.done) break;
          armStall(this.opts.streamIdleMs);
          buffer += decoder.decode(step.value, { stream: true });
          let nl: number;
          while ((nl = buffer.indexOf("\n")) !== -1) {
            const line = buffer.slice(0, nl);
            buffer = buffer.slice(nl + 1);
            for (const ev of handleLine(line)) {
              emittedAny = true;
              yield ev;
            }
          }
        }
        buffer += decoder.decode();
        if (buffer.trim()) for (const ev of handleLine(buffer)) {
          emittedAny = true;
          yield ev;
        }
      } finally {
        clearTimeout(stallTimer);
        reader.cancel().catch(() => undefined);
      }

      if (!sawDone && finishReason === null) {
        throw new ModelCallError("stream_interrupted", "模型响应流在结束前断开", true, undefined, usage?.reasoningTokens ?? null);
      }
      if (!emittedAny || content.trim() === "") {
        throw new ModelCallError(
          "empty_content",
          `模型返回内容为空（finish_reason=${finishReason ?? "无"}，推理 token ${usage?.reasoningTokens ?? "未知"}），可能是推理耗尽了 max_tokens`,
          true,
          undefined,
          usage?.reasoningTokens ?? null,
          finishReason,
        );
      }
      yield { type: "finish", finishReason };
      if (usage) yield { type: "usage", usage };
    } finally {
      clearTimeout(stallTimer);
      deadline.dispose();
    }
  }
}

function emptyUsage(): ModelUsage {
  return { promptTokens: null, completionTokens: null, reasoningTokens: null, totalTokens: null };
}

function usageFields(u: ModelUsage | null): Record<string, unknown> {
  return u ? { promptTokens: u.promptTokens, completionTokens: u.completionTokens, reasoningTokens: u.reasoningTokens } : {};
}
