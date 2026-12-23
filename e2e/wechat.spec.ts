import { expect, test } from "@playwright/test";
import { catFixtures } from "./support/fixtures";
import { mockApi } from "./support/mock-api";

/**
 * T2-5 微信内置浏览器（模拟）：同一台 Pixel 7，UA 末尾带 MicroMessenger（见 playwright.config.ts 的 phone-wechat 项目）。
 * 真机里的微信 WebView 行为不在本期范围；这里只验证站点按 UA 做出的分支，以及这个 UA 下整条主线不出岔子。
 */
const exact = catFixtures.exact;
const NOW = new Date("2026-12-10T04:00:00Z");

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
});

test("UA 带 MicroMessenger", async ({ page }) => {
  await page.goto("/cat");
  expect(await page.evaluate(() => navigator.userAgent)).toMatch(/MicroMessenger\/\d/);
});

test("分享面板：给出「长按图片保存」的提示，卡片是真正的 <img>（长按可存），保存入口仍在", async ({ page }) => {
  await mockApi(page, exact);
  await page.goto(`/cat/r/${exact.id}`);
  const panel = page.getByTestId("share-card-panel");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("在微信里请长按图片保存。");
  // 分享卡靠近视口才开始加载（卡片 <img> 到那时才有 src）：先滚到面板
  await panel.scrollIntoViewIfNeeded();
  const img = panel.getByTestId("share-card-image");
  await expect(img).toHaveAttribute("src", /\/api\/cat\/card\/|^blob:/);
  expect(await img.evaluate((el: HTMLImageElement) => el.tagName)).toBe("IMG");
  await expect(panel.getByRole("link", { name: "保存卡片" })).toBeVisible();
});

test("输入页到结果页的主线在这个 UA 下走得通（选择照片的入口是普通文件框，不依赖相机直拍）", async ({ page }) => {
  await mockApi(page, exact, { record: { ...exact.record, status: "draft", features: null, lore: null, reading: null } });
  await page.goto("/cat", { waitUntil: "networkidle" });
  // 「选择照片」走 accept=image/*，微信 WebView 会弹出相册与拍照的选单
  await expect(page.getByTestId("photo-input")).toHaveAttribute("accept", "image/*");
  await page.getByLabel("猫名").fill("雪团");
  await page.getByLabel("出生日期：年").selectOption("2024");
  await page.getByLabel("出生日期：月").selectOption("5");
  await page.getByLabel("出生日期：日").selectOption("20");
  await page.getByText("母", { exact: true }).click();
  await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
  await expect(page).toHaveURL(new RegExp(`/cat/r/${exact.id}$`));
  await page.getByRole("button", { name: "生成解读" }).click();
  await expect(page.locator("#reading [data-basis]").first()).toBeVisible();
  await expect(page.getByTestId("share-card-panel")).toContainText("在微信里请长按图片保存。");
});

test("页面请求外域为 0（微信里一个外域请求也不该有）", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const external: string[] = [];
  page.on("request", (r) => {
    const u = r.url();
    if (!u.startsWith("data:") && !u.startsWith("blob:") && new URL(u).origin !== origin) external.push(u);
  });
  await mockApi(page, exact);
  await page.goto(`/cat/r/${exact.id}`, { waitUntil: "networkidle" });
  await expect(page.getByTestId("share-card-panel")).toBeVisible();
  expect(external).toEqual([]);
});

test.describe("对照：普通浏览器 UA 不显示微信提示", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36" });
  test("没有「长按图片保存」", async ({ page }) => {
    await mockApi(page, exact);
    await page.goto(`/cat/r/${exact.id}`);
    await expect(page.getByTestId("share-card-panel")).toBeVisible();
    await expect(page.getByTestId("share-card-panel")).not.toContainText("在微信里");
  });
});
