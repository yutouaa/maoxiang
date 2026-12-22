import { expect, test } from "@playwright/test";

// 抠图的推理线程在生产构建里能跑起来：本站的运行时和模型、只给 worker 目录放开的 wasm 策略、零外域请求。
test("抠图线程在内容安全策略下跑通，页面本身的策略不放宽", async ({ page, request }) => {
  const worker = await request.get("/pet-cutout/v1/worker.js");
  expect(worker.headers()["content-security-policy"]).toContain("'wasm-unsafe-eval'");
  const home = await request.get("/");
  expect(home.headers()["content-security-policy"]).not.toContain("wasm-unsafe-eval");

  const outside: string[] = [];
  const base = new URL(home.url()).origin;
  page.context().on("request", (r) => {
    if (!r.url().startsWith(base) && !/^(blob|data):/.test(r.url())) outside.push(r.url());
  });
  await page.goto("/");

  const result = await page.evaluate(
    () =>
      new Promise<{ length?: number; error?: string }>((resolve) => {
        const w = new Worker("/pet-cutout/v1/worker.js");
        w.onerror = (e) => resolve({ error: e.message || "worker error" });
        w.onmessage = (e) => resolve({ length: e.data.mask?.length, error: e.data.error });
        w.postMessage({ id: 1, input: new Float32Array(3 * 320 * 320) });
      }),
  );
  expect(result.error).toBeUndefined();
  expect(result.length).toBe(320 * 320);
  expect(outside).toEqual([]);
});
