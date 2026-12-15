import { expect, test } from "@playwright/test";

// 健康检查与请求 id 走真实的生产构建：proxy.ts 只有在 next start 下才真正生效，vitest 里只能测函数本身。
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test.describe("健康检查", () => {
  test("GET /api/health：200，只有状态与各项 ok，不缓存", async ({ request }) => {
    const res = await request.get("/api/health");
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toBe("no-store");
    expect(res.headers()["content-type"]).toContain("application/json");
    const body = await res.json();
    expect(body).toMatchObject({ status: "ok", checks: { runtime: "ok", database: "ok" } });
    expect(Object.keys(body).sort()).toEqual(["checks", "status", "time", "uptimeSeconds"]);
  });

  test("HEAD 也行（探针常用）", async ({ request }) => {
    expect((await request.head("/api/health")).status()).toBe(200);
  });

  test("不占限流：连续调用不影响业务接口", async ({ request }) => {
    for (let i = 0; i < 5; i++) expect((await request.get("/api/health")).status()).toBe(200);
  });
});

test.describe("请求 id", () => {
  test("页面、接口、错误响应都带 x-request-id（UUID）", async ({ request }) => {
    for (const path of ["/", "/cat", "/api/health", "/api/cat/readings/abcdefghijklmnop12345", "/no-such-page"]) {
      const res = await request.get(path);
      expect(res.headers()["x-request-id"], path).toMatch(UUID);
    }
    const bad = await request.post("/api/cat/readings", { data: { bad: 1 } });
    expect(bad.status()).toBe(400);
    expect(bad.headers()["x-request-id"]).toMatch(UUID);
  });

  test("每个请求一个新的 id", async ({ request }) => {
    const a = (await request.get("/api/health")).headers()["x-request-id"];
    const b = (await request.get("/api/health")).headers()["x-request-id"];
    expect(a).not.toBe(b);
  });

  test("请求自带的合格 id 原样返回，含不安全字符的被换掉", async ({ request }) => {
    const own = await request.get("/api/health", { headers: { "x-request-id": "client-trace-0001" } });
    expect(own.headers()["x-request-id"]).toBe("client-trace-0001");
    const page = await request.get("/cat", { headers: { "x-request-id": "client-trace-0002" } });
    expect(page.headers()["x-request-id"]).toBe("client-trace-0002");
    const bad = await request.get("/api/health", { headers: { "x-request-id": "has spaces and <tags>" } });
    expect(bad.headers()["x-request-id"]).toMatch(UUID);
  });

  test("静态资源不经过 proxy：没有请求 id", async ({ request }) => {
    const res = await request.get("/icon.svg");
    expect(res.status()).toBe(200);
    expect(res.headers()["x-request-id"]).toBeUndefined();
  });

  test("安全响应头仍然在（proxy 没有冲掉 next.config 的头）", async ({ request }) => {
    const res = await request.get("/cat");
    expect(res.headers()["content-security-policy"]).toContain("default-src 'self'");
    expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  });
});
