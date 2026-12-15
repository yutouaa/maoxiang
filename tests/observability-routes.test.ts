import { afterEach, describe, expect, it } from "vitest";
import * as healthRoute from "@/app/api/health/route";
import { ContractError } from "@/lib/contracts";
import { healthResponse } from "@/lib/platform/health";
import { createLogger } from "@/lib/platform/log";
import { handle } from "@/lib/platform/route";
import { createRuntime, setRuntime } from "@/lib/platform/runtime";
import { api, catInput, createOk, events, installRuntime, resetRuntime } from "./helpers/api";

afterEach(() => resetRuntime());

const parse = (lines: string[]) => lines.map((l) => JSON.parse(l) as Record<string, unknown>);

describe("GET /api/health", () => {
  it("200：运行时与存储都通，响应体只有状态与各项 ok；不缓存；带请求 id", async () => {
    installRuntime();
    const res = await healthRoute.GET(new Request("http://localhost/api/health"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
    const body = await res.json();
    expect(body).toMatchObject({ status: "ok", checks: { runtime: "ok", database: "ok" } });
    expect(new Date(body.time).getTime()).not.toBeNaN();
    expect(Number.isInteger(body.uptimeSeconds)).toBe(true);
    expect(Object.keys(body).sort()).toEqual(["checks", "status", "time", "uptimeSeconds"]);
  });

  it("沿用请求自带的合格 id", async () => {
    installRuntime();
    const res = await healthRoute.GET(new Request("http://localhost/api/health", { headers: { "x-request-id": "probe-0001-abc" } }));
    expect(res.headers.get("x-request-id")).toBe("probe-0001-abc");
  });

  it("503：存储不可用。响应体不泄露细节，细节在日志里（带同一个请求 id）", async () => {
    const h = installRuntime();
    h.rt.store.ping = () => {
      throw new Error("disk I/O error at /srv/secret/maoxiang.db");
    };
    const res = await healthRoute.GET(new Request("http://localhost/api/health", { headers: { "x-request-id": "probe-0002-abc" } }));
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text)).toMatchObject({ status: "error", checks: { runtime: "ok", database: "fail" } });
    expect(text).not.toContain("secret");
    const log = parse(h.logs).find((l) => l.event === "health.database_failed");
    expect(log).toMatchObject({ level: "error", requestId: "probe-0002-abc", reason: "Error" });
    expect(JSON.stringify(log)).not.toContain("secret");
  });

  it("503：运行时装配失败（配置不合法）也是 503，而不是裸 500", async () => {
    const lines: string[] = [];
    const res = healthResponse(new Request("http://localhost/api/health"), {
      getRuntime: () => createRuntime({ env: { MODEL_MODE: "live" }, housekeeping: false }),
      log: createLogger({ sink: (l) => lines.push(l) }),
    });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ status: "error", checks: { runtime: "fail" } });
    expect(parse(lines)[0]).toMatchObject({ event: "health.runtime_failed" });
    expect(lines.join("")).not.toContain("LLM_API_KEY");
  });

  it("不占限流名额：即使每日额度为 1，健康检查也可以连续调用", async () => {
    installRuntime({ env: { RATE_DAILY_CREATE: "1" } });
    for (let i = 0; i < 5; i++) expect((await healthRoute.GET(new Request("http://localhost/api/health"))).status).toBe(200);
    expect((await api.create("cat", catInput())).status).toBe(200);
  });
});

describe("路由外壳：请求 id 与错误上报", () => {
  it("API 响应带 x-request-id；请求自带的合格 id 原样返回", async () => {
    installRuntime();
    const own = await api.create("cat", catInput(), { "x-request-id": "client-trace-0001" });
    expect(own.headers.get("x-request-id")).toBe("client-trace-0001");
    const gen = await api.create("cat", catInput());
    expect(gen.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
    const bad = await api.create("cat", catInput(), { "x-request-id": "bad id\twith tab" });
    expect(bad.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("这次请求触发的日志都带同一个 requestId，包括解读事件流里（写作器在流里写的日志）", async () => {
    const holder: { h?: ReturnType<typeof installRuntime> } = {};
    holder.h = installRuntime({
      writer: {
        async *write() {
          holder.h!.rt.log.info("writer.step");
          await new Promise((r) => setTimeout(r, 1));
          holder.h!.rt.log.info("writer.step.after-await");
        },
      },
    });
    const created = await api.create("cat", catInput(), { "x-request-id": "req-create-0001" });
    expect(created.status).toBe(200);
    const { id } = (await created.json()) as { id: string };
    const res = await api.reading("cat", id);
    const readingRequestId = res.headers.get("x-request-id");
    expect(readingRequestId).toMatch(/^[0-9a-f-]{36}$/);
    await events(res);
    const lines = parse(holder.h.logs);
    expect(lines.find((l) => l.event === "reading.created")).toMatchObject({ requestId: "req-create-0001" });
    // 流是由读取方驱动的，不在路由函数的调用栈里：日志仍属于发起解读的那次请求，而不是创建请求或无主
    for (const event of ["writer.step", "writer.step.after-await"]) {
      expect(lines.find((l) => l.event === event), event).toMatchObject({ requestId: readingRequestId });
    }
  });

  it("未预期的异常：500 与统一错误体，响应体不泄露内部信息；同时写 error.report（带请求 id、方法、路径，没有查询串）", async () => {
    const h = installRuntime();
    const res = await handle(
      new Request("http://localhost/api/cat/readings?name=雪团", { method: "POST", headers: { "x-request-id": "req-boom-00001" } }),
      () => {
        throw new Error("内部细节 /srv/secret");
      },
    );
    expect(res.status).toBe(500);
    expect(res.headers.get("x-request-id")).toBe("req-boom-00001");
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: { code: "internal", message: "服务出了点问题，请稍后再试" } });
    expect(text).not.toContain("secret");
    await Promise.resolve();
    const report = parse(h.logs).find((l) => l.event === "error.report");
    expect(report).toMatchObject({ level: "error", source: "route", method: "POST", path: "/api/cat/readings", requestId: "req-boom-00001", errorMessage: "内部细节 /srv/secret" });
    expect(JSON.stringify(report)).not.toContain("雪团");
    expect(parse(h.logs).some((l) => l.event === "route.unhandled")).toBe(false);
  });

  it("业务错误（契约内）不是故障，不上报", async () => {
    const h = installRuntime();
    const res = await handle(new Request("http://localhost/x"), () => {
      throw new ContractError("not_found", "找不到");
    });
    expect(res.status).toBe(404);
    expect(parse(h.logs).some((l) => l.event === "error.report")).toBe(false);
    const bad = await api.create("cat", { bad: 1 });
    expect(bad.status).toBe(400);
    expect(parse(h.logs).some((l) => l.event === "error.report")).toBe(false);
  });

  it("配置了 ERROR_REPORT_URL：意外异常外发一份，请求不被拖慢也不受影响", async () => {
    const posted: { url: string; body: Record<string, unknown> }[] = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      posted.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response(null, { status: 204 });
    }) as typeof fetch;
    installRuntime({ env: { ERROR_REPORT_URL: "https://errors.example.test/ingest" }, fetch: fetchImpl });
    const res = await handle(new Request("http://localhost/api/cat/readings", { method: "POST" }), () => {
      throw new Error("炸了");
    });
    expect(res.status).toBe(500);
    await new Promise((r) => setTimeout(r, 0));
    expect(posted).toHaveLength(1);
    expect(posted[0].url).toBe("https://errors.example.test/ingest");
    expect(posted[0].body).toMatchObject({ service: "maoxiang", source: "route", errorMessage: "炸了" });
  });

  it("运行时起不来：外壳仍回统一 500，并有兜底的 error.report", async () => {
    setRuntime(undefined as never);
    resetRuntime();
    const orig = process.env.MODEL_MODE;
    process.env.MODEL_MODE = "live"; // 缺 LLM_*，装配会失败
    const out: string[] = [];
    const write = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array) => (out.push(String(chunk)), true)) as typeof process.stdout.write;
    try {
      const res = await handle(new Request("http://localhost/api/cat/readings", { method: "POST" }), () => new Response("不会走到这里"));
      expect(res.status).toBe(500);
      expect((await res.json()).error.code).toBe("internal");
    } finally {
      process.stdout.write = write;
      if (orig === undefined) delete process.env.MODEL_MODE;
      else process.env.MODEL_MODE = orig;
    }
    expect(out.join("")).toContain("error.report");
    expect(out.join("")).not.toContain("sk-");
  });
});

describe("请求 id 对既有流程没有副作用", () => {
  it("创建、解读、读回照旧可用", async () => {
    installRuntime();
    const { id } = await createOk("cat", catInput());
    expect((await events(await api.reading("cat", id))).length).toBeGreaterThan(0);
    expect((await api.get("cat", id)).status).toBe(200);
  });
});
