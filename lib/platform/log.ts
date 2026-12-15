/**
 * 结构化日志（一行一个 JSON，写 stdout），带脱敏（总则 5：不把密钥、原图、生日明文写进日志）。
 * 规则：这些键的值一律替换为 [已脱敏]，不管嵌套多深；字符串里出现 data URL（图片）或 sk- 长串也会被抹掉。
 */

import { currentRequestId } from "./request-context";

const REDACTED_KEYS = new Set([
  "apikey",
  "api_key",
  "authorization",
  "password",
  "token",
  "deletetoken",
  "delete_token",
  "photo",
  "image",
  "bytes",
  "dataurl",
  "data_url",
  "birth",
  "birthday",
  "adoption",
  "name",
  "input",
  "messages",
  "prompt",
  "content",
  "text",
  // 账号：手机号、验证码、会话与密钥不进日志
  "phone",
  "phonenumber",
  "otp",
  "smscode",
  "secret",
  "cookie",
  "setcookie",
  "set-cookie",
]);

const DATA_URL = /data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]{16,}/gi;
const SK_KEY = /(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{16,}/g;
const BEARER = /Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;

export function redactString(s: string): string {
  return s.replace(DATA_URL, "[图片已脱敏]").replace(SK_KEY, "[密钥已脱敏]").replace(BEARER, "Bearer [已脱敏]");
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[过深]";
  if (typeof value === "string") return redactString(value);
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Uint8Array) return `[二进制 ${value.byteLength} 字节]`;
  if (value instanceof Error) return { name: value.name, message: redactString(value.message) };
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = REDACTED_KEYS.has(k.toLowerCase()) ? "[已脱敏]" : redact(v, depth + 1);
  }
  return out;
}

export type LogLevel = "debug" | "info" | "warn" | "error";
export interface Logger {
  debug(event: string, fields?: Record<string, unknown>): void;
  info(event: string, fields?: Record<string, unknown>): void;
  warn(event: string, fields?: Record<string, unknown>): void;
  error(event: string, fields?: Record<string, unknown>): void;
}

export type LogSink = (line: string) => void;

export function createLogger(opts: { sink?: LogSink; level?: LogLevel; now?: () => Date } = {}): Logger {
  const order: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
  const min = order[opts.level ?? "info"];
  const sink = opts.sink ?? ((line: string) => process.stdout.write(line + "\n"));
  const now = opts.now ?? (() => new Date());
  const emit = (level: LogLevel, event: string, fields?: Record<string, unknown>) => {
    if (order[level] < min) return;
    // 请求处理期间的日志自动带上请求 id（见 request-context.ts）；调用方显式给了 requestId 则以调用方为准
    const requestId = currentRequestId();
    const record = { t: now().toISOString(), level, event, ...(requestId ? { requestId } : {}), ...(redact(fields ?? {}) as object) };
    sink(JSON.stringify(record));
  };
  return {
    debug: (e, f) => emit("debug", e, f),
    info: (e, f) => emit("info", e, f),
    warn: (e, f) => emit("warn", e, f),
    error: (e, f) => emit("error", e, f),
  };
}

export const nullLogger: Logger = { debug() {}, info() {}, warn() {}, error() {} };
