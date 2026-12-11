import { expect, test } from "@playwright/test";

test.describe("信息页", () => {
  test("页脚能进「关于本站」与「免责声明与隐私说明」，三类声明都在，页内目录能跳转", async ({ page }) => {
    await page.goto("/cat");
    await page.getByRole("navigation", { name: "站点信息" }).getByRole("link", { name: "免责声明与隐私说明" }).click();
    await expect(page).toHaveURL(/\/cat\/legal$/);
    const main = page.locator("main");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("免责声明与隐私说明");
    for (const h of ["仅供娱乐", "照片不保存", "数据发往模型"]) {
      await expect(main.getByRole("heading", { level: 2, name: h })).toBeVisible();
    }
    await main.getByRole("navigation", { name: "本页目录" }).getByRole("link", { name: "数据发往模型" }).click();
    await expect(page).toHaveURL(/#model$/);

    await page.getByRole("navigation", { name: "站点信息" }).getByRole("link", { name: "关于本站" }).click();
    await expect(page).toHaveURL(/\/cat\/about$/);
    await expect(page.locator("main").getByRole("heading", { level: 1 })).toHaveText("关于本站");
    await page.locator("main").getByRole("link", { name: "回到起盘页" }).click();
    await expect(page).toHaveURL(/\/cat$/);
  });

  test("两页都是静态内容：请求外域为 0，没有 JS 报错，手机宽度不横向滚动", async ({ page, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    const external: string[] = [];
    const errors: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (url.startsWith("data:") || url.startsWith("blob:")) return;
      if (new URL(url).origin !== origin) external.push(url);
    });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width: 360, height: 740 });
    for (const path of ["/cat/about", "/cat/legal"]) {
      await page.goto(path, { waitUntil: "networkidle" });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} 横向溢出`).toBeLessThanOrEqual(0);
    }
    expect(external).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("未登记的物种没有信息页", async ({ page }) => {
    const res = await page.goto("/nope/about");
    expect(res?.status()).toBe(404);
  });
});
