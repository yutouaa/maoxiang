import { expect, test } from "@playwright/test";

// 验收标准 6：浏览器端请求外域为 0（总则 5）。
// 打开首页，等网络空闲，所有请求都必须落在本域名；响应头带 CSP，connect-src 限定 self。
test("首页请求外域为 0", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const external: string[] = [];
  page.on("request", (req) => {
    const url = req.url();
    if (url.startsWith("data:") || url.startsWith("blob:")) return;
    if (new URL(url).origin !== origin) external.push(url);
  });

  const response = await page.goto("/", { waitUntil: "networkidle" });
  expect(response?.status()).toBe(200);
  expect(external).toEqual([]);

  const csp = response?.headers()["content-security-policy"] ?? "";
  expect(csp).toContain("connect-src 'self'");
  expect(csp).toContain("default-src 'self'");
});
