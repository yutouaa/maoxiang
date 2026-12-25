import { expect, test } from "@playwright/test";

// 缓存头与预载只有在生产构建（next start）里才真正生效：vitest 里只能测配置本身（tests/t2/perf-guards.test.ts）。

test.describe("静态图的缓存头与请求 id", () => {
  for (const path of ["/art/damask.webp", "/art/scroll-small.webp", "/pets/cat/black-longhair-v2.webp", "/icon.svg"]) {
    test(`${path}：一天内不核对，过期后先用旧的并后台核对；不带 x-request-id（不经过 proxy）`, async ({ request }) => {
      const res = await request.get(path);
      expect(res.status()).toBe(200);
      expect(res.headers()["cache-control"]).toBe("public, max-age=86400, stale-while-revalidate=604800");
      expect(res.headers()["x-request-id"]).toBeUndefined();
      // CSP 等全站响应头仍在
      expect(res.headers()["x-content-type-options"]).toBe("nosniff");
    });
  }

  test("/pet-cutout 仍是 immutable 且带自己的 CSP（wasm），也不经过 proxy", async ({ request }) => {
    const res = await request.get("/pet-cutout/v1/worker.js");
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("immutable");
    expect(res.headers()["content-security-policy"]).toContain("wasm-unsafe-eval");
    expect(res.headers()["x-request-id"]).toBeUndefined();
  });

  test("图片优化接口是关着的：站内图片、分享卡地址都取不到", async ({ request }) => {
    for (const src of ["/art/damask.webp", "/api/brand/og.png"]) {
      const res = await request.get(`/_next/image?url=${encodeURIComponent(src)}&w=640&q=75`);
      expect(res.status(), src).toBe(404);
    }
  });

  test("页面与接口仍带 x-request-id", async ({ request }) => {
    for (const path of ["/cat", "/api/health"]) expect((await request.get(path)).headers()["x-request-id"], path).toBeTruthy();
  });
});

test.describe("首屏预载", () => {
  test("内页与输入页的 head 里预载红绫（高优先级）", async ({ request }) => {
    for (const path of ["/cat", "/cat/about", "/cat/lore", "/account"]) {
      const html = await (await request.get(path)).text();
      expect(html, path).toMatch(/<link rel="preload" href="\/art\/damask\.webp" as="image" fetchPriority="high"\/?>/);
    }
  });

  test("首页响应头里有默认那只猫的预载", async ({ request }) => {
    const link = (await request.get("/")).headers()["link"] ?? "";
    expect(link).toMatch(/<\/pets\/cat\/[^>]+\.webp>; rel=preload; as="image"/);
  });
});
