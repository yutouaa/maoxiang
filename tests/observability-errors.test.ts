import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildErrorReport,
  contextFromRequestError,
  createErrorReporter,
  installProcessErrorHooks,
  type ErrorReport,
} from "@/lib/platform/error-report";
import { createLogger } from "@/lib/platform/log";
import { runWithRequest } from "@/lib/platform/request-context";

const SK = (tail: string) => ["sk", tail].join("-");
const AT = new Date("2026-12-15T04:00:00Z");

function boom(message = "库忙"): Error {
  return new TypeError(message);
}

describe("错误报告的内容", () => {
  it("只含类型、脱敏的消息、堆栈帧与路径；路径去掉查询串；没有的字段不出现", () => {
    const err = boom(`连接失败 ${SK("abcdefghijklmnopqrstu")}`);
    const r = buildErrorReport(err, { source: "route", method: "POST", path: "/api/cat/readings?name=雪团&birth=2021-06-15", requestId: "req-aaaaaaaa" }, AT);
    expect(r).toMatchObject({ source: "route", method: "POST", path: "/api/cat/readings", requestId: "req-aaaaaaaa", errorType: "TypeError", at: "2026-12-15T04:00:00.000Z" });
    const text = JSON.stringify(r);
    expect(text).not.toContain("abcdefghijklmnop");
    expect(text).not.toContain("雪团");
    expect(text).not.toContain("2021-06-15");
    expect(r.stack).toBeDefined();
    expect(r.stack!.split("\n").every((l) => l.startsWith("at "))).toBe(true);
    expect(r.stack!.split("\n").length).toBeLessThanOrEqual(10);
    expect(r.stack).not.toContain("连接失败");
    expect("routePath" in r).toBe(false);
    expect("digest" in r).toBe(false);
  });

  it("非 Error 的抛出物也能整理；Next 的 digest 被带上", () => {
    const r = buildErrorReport({ digest: "1234567890" }, { source: "render" }, AT);
    expect(r.errorType).toBe("NonError");
    expect(r.digest).toBe("1234567890");
    expect(buildErrorReport("字符串异常", { source: "action" }, AT).errorMessage).toBe("字符串异常");
    expect(buildErrorReport(null, { source: "action" }, AT).errorMessage).toBe("");
  });

  it("消息再长也截断；请求 id 缺省取当前请求上下文", () => {
    expect(buildErrorReport(new Error("x".repeat(5000)), { source: "route" }, AT).errorMessage).toHaveLength(500);
    const r = runWithRequest({ requestId: "ctx-request-id" }, () => buildErrorReport(boom(), { source: "route" }, AT));
    expect(r.requestId).toBe("ctx-request-id");
  });

  it("指纹：同一处同类错误相同（消息里的数字不算），不同类型不同", () => {
    const a = (n: number) => buildErrorReport(Object.assign(new Error(`记录 ${n} 写入失败`), { stack: "Error: x\n    at f (/srv/app/a.js:10:5)" }), { source: "route" }, AT);
    expect(a(1).fingerprint).toBe(a(2).fingerprint);
    expect(a(1).fingerprint).toMatch(/^[0-9a-f]{12}$/);
    const other = buildErrorReport(Object.assign(new RangeError("记录 1 写入失败"), { stack: "RangeError: x\n    at f (/srv/app/a.js:10:5)" }), { source: "route" }, AT);
    expect(other.fingerprint).not.toBe(a(1).fingerprint);
    // 行号变化不改变指纹（同一处代码，改了几行之后仍算同一类）
    const moved = buildErrorReport(Object.assign(new Error("记录 1 写入失败"), { stack: "Error: x\n    at f (/srv/app/a.js:99:7)" }), { source: "route" }, AT);
    expect(moved.fingerprint).toBe(a(1).fingerprint);
  });
});

describe("错误上报器", () => {
  const setup = (opts: Partial<Parameters<typeof createErrorReporter>[0]> = {}) => {
    const lines: Record<string, unknown>[] = [];
    const log = createLogger({ sink: (l) => lines.push(JSON.parse(l)) });
    const sent: { url: string; body: Record<string, unknown>; headers: Headers }[] = [];
    let t = 0;
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      sent.push({ url: String(url), body: JSON.parse(String(init?.body)), headers: new Headers(init?.headers) });
      return new Response(null, { status: 204 });
    });
    const reporter = createErrorReporter({ log, fetch: fetchImpl as unknown as typeof fetch, now: () => new Date(AT.getTime() + t), ...opts });
    return { lines, sent, fetchImpl, reporter, advance: (ms: number) => (t += ms) };
  };

  it("没有配置地址：只写一行 error.report 日志，不发请求", async () => {
    const { lines, fetchImpl, reporter } = setup();
    await reporter.report(boom(), { source: "route", path: "/api/x", requestId: "req-aaaaaaaa" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: "error", event: "error.report", source: "route", requestId: "req-aaaaaaaa", errorType: "TypeError" });
  });

  it("配置了地址：把同一份报告 POST 过去，带 service 名", async () => {
    const { sent, reporter } = setup({ url: "https://errors.example.test/ingest/abc" });
    await reporter.report(boom(), { source: "render", routePath: "/[species]", digest: "d1" });
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe("https://errors.example.test/ingest/abc");
    expect(sent[0].headers.get("content-type")).toBe("application/json");
    expect(sent[0].body).toMatchObject({ service: "maoxiang", source: "render", routePath: "/[species]", digest: "d1", errorType: "TypeError" });
    expect((sent[0].body as unknown as ErrorReport).fingerprint).toMatch(/^[0-9a-f]{12}$/);
  });

  it("同一指纹在去重窗口内只外发一次，日志每次都写；过了窗口再发", async () => {
    const { lines, sent, reporter, advance } = setup({ url: "https://errors.example.test/x", dedupeMs: 60_000 });
    const err = Object.assign(boom(), { stack: "TypeError: x\n    at f (/srv/a.js:1:1)" });
    await reporter.report(err, { source: "route" });
    await reporter.report(err, { source: "route" });
    advance(30_000);
    await reporter.report(err, { source: "route" });
    expect(sent).toHaveLength(1);
    expect(lines.filter((l) => l.event === "error.report")).toHaveLength(3);
    advance(31_000);
    await reporter.report(err, { source: "route" });
    expect(sent).toHaveLength(2);
    // 不同的错误不受影响
    await reporter.report(new RangeError("另一个"), { source: "route" });
    expect(sent).toHaveLength(3);
  });

  it("接收端挂了、超时、返回 5xx：只记一行警告，不抛出，日志里没有地址", async () => {
    const secretUrl = "https://errors.example.test/ingest/TOKEN-should-not-leak";
    const cases: [string, typeof fetch][] = [
      ["拒绝连接", (async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }); }) as unknown as typeof fetch],
      ["超时", (async () => { throw new DOMException("timed out", "TimeoutError"); }) as unknown as typeof fetch],
      ["5xx", (async () => new Response("no", { status: 503 })) as unknown as typeof fetch],
    ];
    for (const [label, f] of cases) {
      const { lines, reporter } = setup({ url: secretUrl, fetch: f });
      await expect(reporter.report(boom(label), { source: "route" }), label).resolves.toBeUndefined();
      const warn = lines.find((l) => l.event === "error.report.sink_failed");
      expect(warn, label).toBeDefined();
      expect(JSON.stringify(lines)).not.toContain("TOKEN-should-not-leak");
    }
  });

  it("报告里不含请求头与请求体：只有约定的字段", async () => {
    const { sent, reporter } = setup({ url: "https://errors.example.test/x" });
    await reporter.report(boom(), { source: "route", method: "DELETE", path: "/api/cat/readings/abc" });
    const keys = Object.keys(sent[0].body).sort();
    expect(keys).toEqual(["at", "errorMessage", "errorType", "fingerprint", "method", "path", "service", "source", "stack"].sort());
  });
});

describe("Next 的 onRequestError 参数", () => {
  it("routeType 对应到 source；请求 id 取自请求头（数组取首个、不合格丢弃）", () => {
    const req = (headers: Record<string, string | string[]>) => ({ path: "/cat?x=1", method: "GET", headers });
    const ctx = (routeType: "render" | "route" | "action" | "proxy") => ({
      routerKind: "App Router" as const,
      routePath: "/[species]",
      routeType,
      renderSource: "server-rendering" as const,
      revalidateReason: undefined,
    });
    expect(contextFromRequestError(req({ "x-request-id": "req-from-proxy1" }), ctx("render"))).toEqual({
      source: "render",
      requestId: "req-from-proxy1",
      method: "GET",
      path: "/cat?x=1",
      routePath: "/[species]",
    });
    expect(contextFromRequestError(req({ "x-request-id": ["req-first-0001", "req-second-02"] }), ctx("action")).requestId).toBe("req-first-0001");
    expect(contextFromRequestError(req({ "x-request-id": "bad id" }), ctx("route")).requestId).toBeUndefined();
    expect(contextFromRequestError(req({}), ctx("proxy")).source).toBe("proxy");
  });
});

describe("进程级未捕获异常", () => {
  const KEY = Symbol.for("maoxiang.processErrorHooks");
  afterEach(() => {
    delete (globalThis as Record<symbol, unknown>)[KEY];
  });

  it("只装一次；触发时写一份 source=process 的报告，不改变进程行为（用 monitor，不吞异常）", () => {
    const handlers: Record<string, (...a: unknown[]) => void> = {};
    const proc = { on: vi.fn((ev: string, fn: (...a: unknown[]) => void) => (handlers[ev] = fn)) } as unknown as NodeJS.Process;
    const report = vi.fn(async () => {});
    expect(installProcessErrorHooks({ report }, proc)).toBe(true);
    expect(installProcessErrorHooks({ report }, proc)).toBe(false);
    expect(Object.keys(handlers)).toEqual(["uncaughtExceptionMonitor"]);
    const err = boom("崩了");
    handlers.uncaughtExceptionMonitor(err, "unhandledRejection");
    expect(report).toHaveBeenCalledWith(err, { source: "process", origin: "unhandledRejection" });
  });
});
