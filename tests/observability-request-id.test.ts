import { describe, expect, it } from "vitest";
import type { StreamEvent } from "@/lib/contracts";
import { ndjsonResponse } from "@/lib/platform/http";
import { createLogger } from "@/lib/platform/log";
import { bindRequestContext, currentRequestId, runWithRequest } from "@/lib/platform/request-context";
import { REQUEST_ID_HEADER, newRequestId, requestIdFrom, sanitizeRequestId } from "@/lib/platform/request-id";
import { proxy, config as proxyConfig } from "@/proxy";
import { NextRequest } from "next/server";

describe("请求 id 的取舍", () => {
  it("合格的沿用，其余一律不要", () => {
    expect(sanitizeRequestId("abc12345")).toBe("abc12345");
    expect(sanitizeRequestId("3f2b8c1e-9d4a-4e6f-8a1b-0c2d3e4f5a6b")).toBe("3f2b8c1e-9d4a-4e6f-8a1b-0c2d3e4f5a6b");
    expect(sanitizeRequestId("a.b_c-d.e_f-g")).toBe("a.b_c-d.e_f-g");
    for (const bad of [null, undefined, "", "short", "x".repeat(65), "has space 123", "换行\nINJECT 12345678", "a;b=c12345678", "<script>12345678"]) {
      expect(sanitizeRequestId(bad as string | null | undefined), JSON.stringify(bad)).toBeNull();
    }
  });

  it("requestIdFrom：没有或不合格就生成新的 UUID", () => {
    expect(requestIdFrom(new Headers({ [REQUEST_ID_HEADER]: "client-supplied-id" }))).toBe("client-supplied-id");
    const generated = requestIdFrom(new Headers());
    expect(generated).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(requestIdFrom(new Headers({ [REQUEST_ID_HEADER]: "bad id!" }))).not.toBe("bad id!");
    expect(newRequestId()).not.toBe(newRequestId());
  });
});

describe("请求上下文与日志", () => {
  const capture = () => {
    const lines: Record<string, unknown>[] = [];
    return { lines, log: createLogger({ sink: (l) => lines.push(JSON.parse(l)) }) };
  };

  it("请求里的日志自动带 requestId，请求外的没有", async () => {
    const { lines, log } = capture();
    log.info("outside");
    await runWithRequest({ requestId: "req-aaaaaaaa" }, async () => {
      log.info("inside.sync");
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 1));
      log.info("inside.after-await");
      expect(currentRequestId()).toBe("req-aaaaaaaa");
    });
    log.info("after");
    expect(lines.map((l) => [l.event, l.requestId])).toEqual([
      ["outside", undefined],
      ["inside.sync", "req-aaaaaaaa"],
      ["inside.after-await", "req-aaaaaaaa"],
      ["after", undefined],
    ]);
  });

  it("并发的两个请求互不串号", async () => {
    const { lines, log } = capture();
    await Promise.all(
      ["req-1111111a", "req-2222222b"].map((id, i) =>
        runWithRequest({ requestId: id }, async () => {
          await new Promise((r) => setTimeout(r, 5 - i * 4));
          log.info("work", { n: i });
        }),
      ),
    );
    expect(lines.map((l) => [l.n, l.requestId]).sort()).toEqual([
      [0, "req-1111111a"],
      [1, "req-2222222b"],
    ]);
  });

  it("bindRequestContext：在请求外调用，也回到绑定时的请求里", async () => {
    const { lines, log } = capture();
    const bound = runWithRequest({ requestId: "req-bound-001" }, () => bindRequestContext(async () => log.info("from.bound")));
    await bound();
    log.info("plain");
    expect(lines.map((l) => [l.event, l.requestId])).toEqual([
      ["from.bound", "req-bound-001"],
      ["plain", undefined],
    ]);
  });

  it("事件流：生成器每次 yield 之后恢复，仍在发起请求的上下文里（读取方不在请求的调用栈里）", async () => {
    const { lines, log } = capture();
    const reset: StreamEvent = { type: "reset", data: { reason: "model_retry" } };
    async function* events(): AsyncGenerator<StreamEvent> {
      for (let i = 0; i < 3; i++) {
        log.info("stream.step", { i });
        yield reset;
        await new Promise((r) => setTimeout(r, 1));
      }
      log.info("stream.end");
    }
    const res = await runWithRequest({ requestId: "req-stream-001" }, async () => ndjsonResponse({ events: events(), dispose() {} }, new AbortController()));
    // 在请求之外读取，模拟由 HTTP 服务器驱动
    const text = await res.text();
    expect(text.trim().split("\n")).toHaveLength(3);
    expect(lines.map((l) => [l.event, l.requestId])).toEqual([
      ["stream.step", "req-stream-001"],
      ["stream.step", "req-stream-001"],
      ["stream.step", "req-stream-001"],
      ["stream.end", "req-stream-001"],
    ]);
  });

  it("上下文存在 globalThis 上：另一份模块副本（生产构建的另一个 chunk）也读得到", () => {
    runWithRequest({ requestId: "req-global-01" }, () => {
      const g = globalThis as unknown as Record<symbol, { getStore(): { requestId: string } | undefined }>;
      expect(g[Symbol.for("maoxiang.requestContext")].getStore()?.requestId).toBe("req-global-01");
    });
  });
});

describe("proxy.ts：给每个请求配 id", () => {
  const next = (headers: Record<string, string> = {}, path = "/cat") => proxy(new NextRequest(`http://localhost${path}`, { headers }));

  it("没有就生成：响应头有，转发给路由的请求头也有，且是同一个值", () => {
    const res = next();
    const id = res.headers.get(REQUEST_ID_HEADER);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    // NextResponse.next({ request: { headers } }) 把请求头改写记在 x-middleware-request-* 里
    expect(res.headers.get(`x-middleware-request-${REQUEST_ID_HEADER}`)).toBe(id);
  });

  it("客户端带的合格 id 原样沿用，不合格的换掉", () => {
    expect(next({ [REQUEST_ID_HEADER]: "client-trace-0001" }).headers.get(REQUEST_ID_HEADER)).toBe("client-trace-0001");
    const replaced = next({ [REQUEST_ID_HEADER]: "bad value with spaces" }).headers.get(REQUEST_ID_HEADER);
    expect(replaced).not.toBe("bad value with spaces");
    expect(replaced).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("匹配范围：页面与接口在内，静态资源、字体与图标在外", () => {
    expect(proxyConfig.matcher).toHaveLength(1);
    // matcher 用的是 path-to-regexp 语法，这一条恰好也是合法的正则
    const re = new RegExp(`^${proxyConfig.matcher[0]}$`);
    for (const p of ["/", "/cat", "/cat/about", "/api/health", "/api/cat/readings", "/api/cat/card/abc.png", "/api/brand/og.png", "/robots.txt"]) {
      expect(re.test(p), p).toBe(true);
    }
    for (const p of ["/_next/static/chunks/a.js", "/_next/image", "/fonts/title.woff2", "/art/damask.webp", "/pets/cat/x.webp", "/pet-cutout/v1/worker.js", "/favicon.ico", "/icon.svg"]) {
      expect(re.test(p), p).toBe(false);
    }
  });
});
