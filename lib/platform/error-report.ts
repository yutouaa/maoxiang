import { createHash } from "node:crypto";
import type { Instrumentation } from "next";
import { nullLogger, redactString, type Logger } from "./log";
import { currentRequestId } from "./request-context";
import { sanitizeRequestId } from "./request-id";

/**
 * 错误上报：未预期的服务端错误（路由里的意外异常、页面渲染出错、Server Action 出错、进程级未捕获异常）
 * 统一经这里整理成一份报告：
 *  1. 一定写一行结构化日志 `error.report`（带请求 id、路由、指纹、精简堆栈），无需任何配置；
 *  2. 设置了 ERROR_REPORT_URL 时，再把同一份报告以 JSON POST 过去（失败只记日志，绝不影响请求）。
 *
 * 契约内的业务错误（400、404、429 等 ContractError）不是故障，不在这里上报。
 * 隐私（总则 5）：报告里只有错误类型、脱敏后的消息、堆栈帧、路径与路由模式；
 * 不含请求头与请求体、查询串、生日、照片；消息经 redactString 抹掉密钥与图片数据。接收地址本身（可能带令牌）从不进日志。
 */

export type ErrorSource = "route" | "render" | "action" | "proxy" | "process";

export interface ErrorContext {
  source: ErrorSource;
  /** 缺省取当前请求上下文里的请求 id。 */
  requestId?: string;
  method?: string;
  /** 只取路径部分，查询串会被去掉。 */
  path?: string;
  /** 路由模式，如 /[species]/readings/[id]；比具体路径更适合归类。 */
  routePath?: string;
  /** Next 给服务端渲染错误的摘要，用户在错误页上看到的是同一个值。 */
  digest?: string;
  /** 进程级错误的来源，如 uncaughtException、unhandledRejection。 */
  origin?: string;
}

export interface ErrorReport extends ErrorContext {
  /** 发生时间（ISO）。 */
  at: string;
  /** 同一类错误的指纹（类型、消息去数字、首个堆栈帧），用于去重与归类。 */
  fingerprint: string;
  errorType: string;
  errorMessage: string;
  /** 只保留堆栈帧（不含消息行），最多 10 帧。 */
  stack?: string;
}

const MAX_MESSAGE = 500;
const MAX_STACK_FRAMES = 10;
const MAX_PATH = 200;

function stackFrames(err: unknown): string[] {
  if (!(err instanceof Error) || !err.stack) return [];
  return err.stack
    .split("\n")
    .filter((l) => /^\s+at\s/.test(l))
    .slice(0, MAX_STACK_FRAMES)
    .map((l) => redactString(l.trim()));
}

function digestOf(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "digest" in err) {
    const d = (err as { digest?: unknown }).digest;
    if (typeof d === "string" && d) return d.slice(0, 64);
  }
  return undefined;
}

export function buildErrorReport(err: unknown, ctx: ErrorContext, at: Date = new Date()): ErrorReport {
  const frames = stackFrames(err);
  const errorType = err instanceof Error ? err.name || "Error" : "NonError";
  const rawMessage = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const errorMessage = redactString(rawMessage).slice(0, MAX_MESSAGE);
  const firstFrame = (frames[0] ?? "").replace(/:\d+:\d+\)?$/, "");
  const fingerprint = createHash("sha256")
    .update(`${errorType}|${errorMessage.replace(/\d+/g, "#")}|${firstFrame}`)
    .digest("hex")
    .slice(0, 12);
  const report: ErrorReport = {
    ...ctx,
    requestId: ctx.requestId ?? currentRequestId(),
    digest: ctx.digest ?? digestOf(err),
    path: ctx.path?.split("?")[0].slice(0, MAX_PATH),
    at: at.toISOString(),
    fingerprint,
    errorType,
    errorMessage,
    ...(frames.length > 0 ? { stack: frames.join("\n") } : {}),
  };
  // 值为 undefined 的键不进报告，日志与上报的 JSON 都更干净
  return Object.fromEntries(Object.entries(report).filter(([, v]) => v !== undefined)) as unknown as ErrorReport;
}

export interface ErrorReporter {
  /** 写日志，并在配置了接收地址时上报。永不抛出；返回的 Promise 在上报结束（或没有上报）时完成，调用方可以不等。 */
  report(err: unknown, ctx: ErrorContext): Promise<void>;
}

export interface ErrorReporterOptions {
  log?: Logger;
  /** 接收地址；不给就只写日志。 */
  url?: string | null;
  fetch?: typeof fetch;
  now?: () => Date;
  /** 单次上报的超时，默认 3 秒。 */
  timeoutMs?: number;
  /** 同一指纹在这段时间内只上报一次（日志每次都写），默认 60 秒，防止同一个故障刷屏接收端。 */
  dedupeMs?: number;
}

const MAX_TRACKED_FINGERPRINTS = 200;

export function createErrorReporter(opts: ErrorReporterOptions = {}): ErrorReporter {
  const log = opts.log ?? nullLogger;
  const now = opts.now ?? (() => new Date());
  const timeoutMs = opts.timeoutMs ?? 3000;
  const dedupeMs = opts.dedupeMs ?? 60_000;
  const sendFetch = opts.fetch ?? fetch;
  const lastSent = new Map<string, number>();

  async function send(url: string, report: ErrorReport): Promise<void> {
    const t = now().getTime();
    const last = lastSent.get(report.fingerprint);
    if (last !== undefined && t - last < dedupeMs) return;
    lastSent.delete(report.fingerprint);
    lastSent.set(report.fingerprint, t);
    if (lastSent.size > MAX_TRACKED_FINGERPRINTS) lastSent.delete(lastSent.keys().next().value as string);
    try {
      const res = await sendFetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ service: "maoxiang", ...report }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      await res.body?.cancel().catch(() => {});
      if (!res.ok) log.warn("error.report.sink_failed", { status: res.status });
    } catch (e) {
      // 日志里不写地址（可能带令牌），只写失败的类别
      const code = e instanceof Error && typeof (e.cause as { code?: unknown } | undefined)?.code === "string" ? (e.cause as { code: string }).code : undefined;
      log.warn("error.report.sink_failed", { reason: e instanceof Error ? e.name : "unknown", ...(code ? { code } : {}) });
    }
  }

  return {
    async report(err, ctx) {
      try {
        const report = buildErrorReport(err, ctx, now());
        log.error("error.report", { ...report });
        if (opts.url) await send(opts.url, report);
      } catch {
        // 上报本身出了意外也不能连累请求
      }
    },
  };
}

const HOOKS_KEY = Symbol.for("maoxiang.processErrorHooks");

/**
 * 进程级未捕获异常（含未处理的 Promise 拒绝）发生时写一条报告。
 * 用 uncaughtExceptionMonitor：只旁观，不改变 Node 的默认行为（进程照常退出）。进程在退出前能写出日志，上报则尽力而为。
 */
export function installProcessErrorHooks(reporter: ErrorReporter, proc: NodeJS.Process = process): boolean {
  const g = globalThis as typeof globalThis & { [HOOKS_KEY]?: boolean };
  if (g[HOOKS_KEY]) return false;
  g[HOOKS_KEY] = true;
  proc.on("uncaughtExceptionMonitor", (err, origin) => {
    void reporter.report(err, { source: "process", origin });
  });
  return true;
}

const ROUTE_TYPE_SOURCE = { render: "render", route: "route", action: "action", proxy: "proxy" } as const;

/** 把 Next 的 onRequestError 参数翻成 ErrorContext。 */
export function contextFromRequestError(
  request: Parameters<Instrumentation.onRequestError>[1],
  context: Parameters<Instrumentation.onRequestError>[2],
): ErrorContext {
  const raw = request.headers["x-request-id"];
  return {
    source: ROUTE_TYPE_SOURCE[context.routeType] ?? "render",
    requestId: sanitizeRequestId(Array.isArray(raw) ? raw[0] : raw) ?? undefined,
    method: request.method,
    path: request.path,
    routePath: context.routePath,
  };
}
