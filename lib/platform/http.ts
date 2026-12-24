import { createHash } from "node:crypto";
import { isAuthError } from "@/lib/auth/errors";
import { isCreditError } from "@/lib/credits/errors";
import { ContractError, ERROR_HTTP_STATUS, encodeEvent, isContractError, type ErrorCode, type StreamEvent } from "@/lib/contracts";
import { clientAddress } from "./client-address";
import { retryAfterOf } from "./errors";
import { nullLogger, type Logger } from "./log";
import type { OpenedReading } from "./orchestrator";
import { bindRequestContext } from "./request-context";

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

/**
 * 把任意异常翻成统一的错误响应；未预期的异常对外只说「服务出了点问题」。
 * 未预期的异常交给 onUnexpected（错误上报，会写日志）；没给就只记一行日志。
 */
export function errorResponse(err: unknown, log: Logger = nullLogger, onUnexpected?: (err: unknown) => void): Response {
  if (isContractError(err)) {
    const headers: Record<string, string> = {};
    const retryAfter = retryAfterOf(err);
    if (err.code === "rate_limited" && retryAfter !== null) headers["retry-after"] = String(Math.max(1, Math.ceil(retryAfter)));
    return jsonResponse(errorBody(err.code, err.message), ERROR_HTTP_STATUS[err.code], headers);
  }
  if (isAuthError(err)) {
    // 账号接口的业务错误（手机号不对、验证码不对、限流……）照常返回；只有 internal 是意外，交给上报
    if (err.code === "internal") onUnexpected?.(err);
    const headers: Record<string, string> = {};
    if (err.retryAfterSec !== undefined) headers["retry-after"] = String(Math.max(1, Math.ceil(err.retryAfterSec)));
    return jsonResponse({ error: { code: err.code, message: err.message } }, err.status, headers);
  }
  if (isCreditError(err)) return jsonResponse({ error: { code: err.code, message: err.message } }, err.status);
  if (onUnexpected) onUnexpected(err);
  else log.error("route.unhandled", { message: err instanceof Error ? err.message : String(err) });
  return jsonResponse(errorBody("internal", "服务出了点问题，请稍后再试"), 500);
}

/**
 * 把事件流包成 NDJSON 响应。客户端断开时先中止上游、再收尾，保证锁、名额与点数都放开。
 * abort 由路由传入：中止后编排层与写作器、模型调用都会收到取消信号。
 * 收尾挂在这个信号上，不只靠 cancel：连接在响应开始发送之前就断了的，Next 直接丢下响应体，既不读也不 cancel，
 * 流会一直停在第一个事件上（名额和扣的点数都回不来）。
 */
export function ndjsonResponse(opened: OpenedReading, abort: AbortController): Response {
  const encoder = new TextEncoder();
  const iterator = opened.events;
  let stopped: Promise<void> | undefined;
  // 到点就按断开处理：只连着、不往下读的，不能一直占着锁、名额和那笔还没结的点数
  const expiry = opened.maxMs === undefined ? undefined : setTimeout(() => abort.abort(), opened.maxMs);
  expiry?.unref();
  const dispose = () => {
    clearTimeout(expiry);
    opened.dispose();
  };
  // 先等生成器自己停下再 dispose：提早放锁，旧的写作器还没停、同一份就能再开一个
  const stop = bindRequestContext(() => (stopped ??= iterator.return(undefined).then(dispose, dispose)));
  if (abort.signal.aborted) void stop();
  else abort.signal.addEventListener("abort", () => void stop(), { once: true });
  // pull、cancel 由读取方（HTTP 服务器）驱动，不在请求的调用栈里：绑上请求上下文，流里的日志才带请求 id
  const body = new ReadableStream<Uint8Array>({
    pull: bindRequestContext(async (controller: ReadableStreamDefaultController<Uint8Array>) => {
      try {
        const { value, done } = await iterator.next();
        if (done) {
          controller.close();
          dispose();
          return;
        }
        controller.enqueue(encoder.encode(encodeEvent(value as StreamEvent)));
      } catch {
        dispose();
        controller.error(new Error("事件流中断"));
      }
    }),
    cancel: bindRequestContext(async () => {
      abort.abort();
      await stop();
    }),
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

/** 请求方标识：取可信代理追加的那一项地址（见 client-address.ts），加盐哈希，只用于限流计数，不记原文。 */
export function clientKey(req: Request, salt = process.env.CLIENT_KEY_SALT ?? "maoxiang"): string {
  const ip = clientAddress(req.headers) ?? "unknown";
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 16);
}

/** JSON 接口请求体的字节上限：真实请求只有几百字节（创建约 200 B，改特征不到 2 KB），留足余量即可。 */
export const MAX_JSON_BODY_BYTES = 64 * 1024;

export type BodyRead = { ok: true; bytes: Uint8Array } | { ok: false; reason: "too_large" | "unreadable" };

/**
 * 把请求体读成字节，超过上限就停止读取（不再往内存里攒）。
 * 不能只信 Content-Length：分块传输没有它。超限时不去取消请求流（那会掐断连接，413 就发不出去），
 * 读到这里为止，余下的由服务器在响应结束后丢弃。
 */
export async function readBodyCapped(req: Request, maxBytes: number): Promise<BodyRead> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, reason: "too_large" };
  if (!req.body) return { ok: true, bytes: new Uint8Array(0) };

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) return { ok: false, reason: "too_large" };
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: "unreadable" };
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return { ok: true, bytes };
}

/**
 * 读取 JSON 请求体：不是合法 JSON 返回 undefined，由路由报「不是合法的 JSON」；
 * 超过 MAX_JSON_BODY_BYTES 抛 invalid_input（400），交给路由外壳翻成统一错误体。
 */
export async function readJsonBody(req: Request, maxBytes = MAX_JSON_BODY_BYTES): Promise<unknown> {
  const body = await readBodyCapped(req, maxBytes);
  if (!body.ok) {
    if (body.reason === "too_large") throw new ContractError("invalid_input", "请求内容太大了");
    return undefined;
  }
  try {
    return JSON.parse(new TextDecoder().decode(body.bytes));
  } catch {
    return undefined;
  }
}
