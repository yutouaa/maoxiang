/**
 * 请求 id：每个请求一个，写进响应头 `x-request-id`，也进每一行日志，出了问题凭它把一次请求的日志串起来。
 *
 * 本文件只有纯函数、没有 Node 专有依赖，proxy.ts 与服务端代码共用。
 * 客户端或上游代理自带的 id 只在字符安全（字母、数字、点、下划线、连字符）且长度 8 到 64 时沿用，
 * 否则换成新的：id 会原样写进日志与响应头，不能让外部输入夹带换行或超长内容。
 */

export const REQUEST_ID_HEADER = "x-request-id";

const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;

export function newRequestId(): string {
  return crypto.randomUUID();
}

/** 合格的 id 原样返回，其余（缺失、过短、过长、含不安全字符）返回 null。 */
export function sanitizeRequestId(raw: string | null | undefined): string | null {
  return raw && SAFE_ID.test(raw) ? raw : null;
}

/** 取请求自带的 id，不合格就生成新的。 */
export function requestIdFrom(headers: { get(name: string): string | null }): string {
  return sanitizeRequestId(headers.get(REQUEST_ID_HEADER)) ?? newRequestId();
}
