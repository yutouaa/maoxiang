import { expect, test } from "@playwright/test";
import { makeJpeg } from "./support/photos";

/**
 * 不拦截任何接口：页面直接对着 T1 的真路由（e2e 的 webServer 里 MODEL_MODE=mock，看图与写作是假实现，不联网）。
 * 验证「输入 → 起盘 → 自动识别 → 生成解读 → 刷新仍在 → 删除」这条主线在真实的契约实现上走得通。
 */
test("主线：起盘、照片自动识别、生成解读、刷新后仍是最终版、删除后记录消失", async ({ page }) => {
  await page.goto("/cat");
  await page.getByLabel("猫名").fill("雪团");
  await page.getByText("母", { exact: true }).click();
  await page.getByLabel("出生日期：年").selectOption("2024");
  await page.getByLabel("出生日期：月").selectOption("2");
  await page.getByLabel("出生日期：日").selectOption("29");
  await page.getByTestId("photo-input").setInputFiles(await makeJpeg(page, { width: 1600, height: 1200 }));
  await expect(page.getByText("照片已备好")).toBeVisible();
  await page.getByRole("button", { name: "起盘 · 立三柱" }).click();

  await page.waitForURL(/\/cat\/r\/[A-Za-z0-9_-]+$/);
  const main = page.locator("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("雪团的命盘");
  // 盘面：三柱，时柱为「无」
  await expect(main.getByRole("columnheader", { name: "时柱" })).toBeVisible();
  // 自动上传识别后出现特征芯片（mock 看图）
  await expect(main.locator("#features").getByTestId("feature-status")).not.toContainText("正在识别", { timeout: 15_000 });

  // 生成解读：每段有依据标签，完成后有「由……」徽标
  await main.getByRole("button", { name: "生成解读" }).click();
  await expect(main.getByTestId("generated-by")).toBeVisible({ timeout: 30_000 });
  const basis = main.locator("[data-basis]");
  expect(await basis.count()).toBeGreaterThan(0);
  for (const b of await basis.all()) expect(["classic", "derived"]).toContain(await b.getAttribute("data-basis"));

  // 分享面板：真实的卡片接口出图；起盘时带了照片，浏览器端合成带照片的版本（不上传）
  const panel = main.getByTestId("share-card-panel");
  await expect(panel).toBeVisible();
  await panel.scrollIntoViewIfNeeded(); // 分享卡靠近视口才加载与合成
  await expect(panel.getByTestId("share-card-image")).toHaveAttribute("data-composed", "true", { timeout: 20_000 });

  // 刷新：直接是最终版
  const url = page.url();
  await page.reload();
  await expect(page.locator("main").getByTestId("generated-by")).toBeVisible();
  await expect(page.locator("main").getByRole("button", { name: "生成解读" })).toHaveCount(0);

  // 删除：确认后回首页，再访问就是「不存在」
  await page.locator("main").getByRole("button", { name: "删除这份结果" }).click();
  await page.locator("main").getByRole("button", { name: "确定删除" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto(url);
  await expect(page.locator("main")).toContainText("找不到这份结果");
});
