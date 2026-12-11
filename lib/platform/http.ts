import { createHash } from "node:crypto";
import { ERROR_HTTP_STATUS, encodeEvent, isContractError, type ErrorCode, type StreamEvent } from "@/lib/contracts";
import { retryAfterOf } from "./errors";
import { nullLogger, type Logger } from "./log";
import type { OpenedReading } from "./orchestrator";

/** 路由与编排层之间的 HTTP 辅助：错误响应、NDJSON 流、请求方标识。 */

const NO_STORE = { "cache-control": "no-store" };

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...NO_STORE, ...headers },
  });
}

export function errorBody(code: ErrorCode, message: string) {
  return { error: { code, message } };
}

/** 把任意异常翻成统一的错误响应；未预期的异常记日志，对外只说「服务出了点问题」。 */
export function errorResponse(err: unknown, log: Logger = nullLogger): Response {
  if (isContractError(err)) {
    const headers: Record<string, string> = {};
    const retryAfter = retryAfterOf(err);
    if (err.code === "rate_limited" && retryAfter !== null) headers["retry-after"] = String(Math.max(1, Math.ceil(retryAfter)));
    return jsonResponse(errorBody(err.code, err.message), ERROR_HTTP_STATUS[err.code], headers);
  }
  log.error("route.unhandled", { message: err instanceof Error ? err.message : String(err) });
  return jsonResponse(errorBody("internal", "服务出了点问题，请稍后再试"), 500);
}

/**
 * 把事件流包成 NDJSON 响应。客户端断开（cancel）时先中止上游、再收尾，保证锁与名额被释放。
 * abort 由路由传入：中止后编排层与写作器、模型调用都会收到取消信号。
 */
export function ndjsonResponse(opened: OpenedReading, abort: AbortController): Response {
  const encoder = new TextEncoder();
  const iterator = opened.events;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await iterator.next();
        if (done) {
          controller.close();
          opened.dispose();
          return;
        }
        controller.enqueue(encoder.encode(encodeEvent(value as StreamEvent)));
      } catch {
        opened.dispose();
        controller.error(new Error("事件流中断"));
      }
    },
    async cancel() {
      abort.abort();
      try {
        await iterator.return(undefined);
      } finally {
        opened.dispose();
      }
    },
  });
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store, no-transform",
      "x-accel-buffering": "no",
    },
  });
}

/** 请求方标识：取代理头里的第一个地址，加盐哈希，只用于限流计数，不记原文。 */
export function clientKey(req: Request, salt = process.env.CLIENT_KEY_SALT ?? "maoxiang"): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || req.headers.get("x-real-ip")?.trim() || "unknown";
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 16);
}

/** 读取 JSON 请求体：不是合法 JSON 当作空对象，交给 schema 报「格式不对」。 */
export async function readJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}
