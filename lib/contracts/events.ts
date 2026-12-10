import { z } from "zod";
import { errorBodySchema } from "./errors";
import { loreResultSchema } from "./lore";
import { degradeReasonSchema, readingSchema, sectionKeySchema } from "./reading";
import { resultIdSchema } from "./record";

/**
 * 解读流事件（POST /api/{species}/readings/{id}/reading，application/x-ndjson，每行一个 JSON）。
 *
 * 事件顺序（文法）：
 *   lore → ( delta | reset )* → [ degraded ] → reading → done
 * 或在任意位置以 error 结束（error 之后没有别的事件）。
 *
 * - reset：客户端清空已收到的全部 delta（重试前发）。
 * - degraded：本次改用规则版；之后必有一个 generatedBy 为 rules 的 reading，客户端丢弃已收到的 delta，以它为准。
 * - reading：完整、已通过校验的 ReadingJSON，是最终权威版本；delta 只是流式展示用。
 * - delta 的 text 里，引文占位符已被代码替换为「原文」，模型正文没有「」。
 */
export const streamEventSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("lore"), data: loreResultSchema }),
  z.strictObject({
    type: z.literal("delta"),
    data: z.strictObject({ sectionKey: sectionKeySchema, text: z.string() }),
  }),
  z.strictObject({
    type: z.literal("reset"),
    data: z.strictObject({ reason: z.enum(["critic_retry", "model_retry"]) }),
  }),
  z.strictObject({
    type: z.literal("degraded"),
    data: z.strictObject({ reason: degradeReasonSchema, fallback: z.literal("rules") }),
  }),
  z.strictObject({ type: z.literal("reading"), data: readingSchema }),
  z.strictObject({ type: z.literal("error"), data: errorBodySchema }),
  z.strictObject({
    type: z.literal("done"),
    data: z.strictObject({ id: resultIdSchema, shareUrl: z.string().startsWith("/") }),
  }),
]);
export type StreamEvent = z.infer<typeof streamEventSchema>;
export type StreamEventType = StreamEvent["type"];

export class ProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProtocolError";
  }
}

/** 编码为一行 NDJSON（含结尾换行）。 */
export function encodeEvent(event: StreamEvent): string {
  return JSON.stringify(event) + "\n";
}

/** 解析一行；格式或内容不合法抛 ProtocolError。 */
export function parseEventLine(line: string): StreamEvent {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    throw new ProtocolError("事件流里有无法解析的一行");
  }
  const parsed = streamEventSchema.safeParse(raw);
  if (!parsed.success) throw new ProtocolError(`事件不符合契约：${parsed.error.issues[0]?.message ?? "未知"}`);
  return parsed.data;
}

/** 增量解析器：喂入任意切分的文本块，吐出完整的事件。UTF-8 解码用 TextDecoder 的 stream 模式。 */
export class NdjsonEventParser {
  private buffer = "";

  push(chunk: string): StreamEvent[] {
    this.buffer += chunk;
    const events: StreamEvent[] = [];
    let nl: number;
    while ((nl = this.buffer.indexOf("\n")) !== -1) {
      const line = this.buffer.slice(0, nl).trim();
      this.buffer = this.buffer.slice(nl + 1);
      if (line) events.push(parseEventLine(line));
    }
    return events;
  }

  /** 流结束时调用：处理最后一行（可能没有换行）。 */
  flush(): StreamEvent[] {
    const rest = this.buffer.trim();
    this.buffer = "";
    return rest ? [parseEventLine(rest)] : [];
  }
}

/** 浏览器与服务端通用：把响应体读成事件序列。流提前断开（没有 done 或 error）不在这里判断，由调用方检查。 */
export async function* readEventStream(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parser = new NdjsonEventParser();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      yield* parser.push(decoder.decode(value, { stream: true }));
    }
    yield* parser.push(decoder.decode());
    yield* parser.flush();
  } finally {
    reader.releaseLock();
  }
}

/**
 * 检查一串事件是否符合文法，返回违规描述（空数组为合规）。
 * 编排层、解读模块与 fixtures 的测试共用。
 */
export function checkEventSequence(events: StreamEvent[]): string[] {
  const problems: string[] = [];
  let loreSeen = false;
  let degraded = false;
  let readingSeen = false;
  let ended = false;
  events.forEach((e, i) => {
    const at = `第 ${i + 1} 个事件（${e.type}）`;
    if (ended) {
      problems.push(`${at}出现在结束之后`);
      return;
    }
    switch (e.type) {
      case "lore":
        if (i !== 0) problems.push(`${at}必须是第一个事件`);
        loreSeen = true;
        break;
      case "delta":
      case "reset":
        if (!loreSeen) problems.push(`${at}之前缺少 lore`);
        if (readingSeen) problems.push(`${at}不能出现在 reading 之后`);
        if (degraded) problems.push(`${at}不能出现在 degraded 之后`);
        break;
      case "degraded":
        if (!loreSeen) problems.push(`${at}之前缺少 lore`);
        if (readingSeen) problems.push(`${at}不能出现在 reading 之后`);
        degraded = true;
        break;
      case "reading":
        if (!loreSeen) problems.push(`${at}之前缺少 lore`);
        if (readingSeen) problems.push(`${at}重复`);
        if (degraded && e.data.generatedBy !== "rules") problems.push(`${at}在 degraded 之后必须是规则版`);
        if (!degraded && e.data.generatedBy === "rules") problems.push(`${at}是规则版但没有先发 degraded`);
        readingSeen = true;
        break;
      case "done":
        if (!readingSeen) problems.push(`${at}之前缺少 reading`);
        ended = true;
        break;
      case "error":
        ended = true;
        break;
    }
  });
  if (!ended) problems.push("事件流没有以 done 或 error 结束");
  return problems;
}
