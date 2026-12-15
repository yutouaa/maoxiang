import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { catFixtures } from "./support/fixtures";
import { mockApi } from "./support/mock-api";

interface Raw {
  id: string;
  quote: string;
  polarity: string;
  site_hidden?: boolean;
}
const dir = path.join(process.cwd(), "species", "cat", "lore");
const raw = readdirSync(dir)
  .filter((n) => /^03-条目-.+\.json$/.test(n))
  .flatMap((n) => JSON.parse(readFileSync(path.join(dir, n), "utf8")) as Raw[]);
const shown = raw.filter((e) => !e.site_hidden && (e.polarity === "褒" || e.polarity === "中性"));
const hidden = raw.filter((e) => !shown.includes(e));

test.describe("古籍条目页", () => {
  test("总表：条数与可展示条数一致，页脚能进，点进条目页看到逐字原文", async ({ page }) => {
    await page.goto("/cat");
    await page.getByRole("navigation", { name: "站点信息" }).getByRole("link", { name: "古籍条文" }).click();
    await expect(page).toHaveURL(/\/cat\/lore$/);
    const main = page.locator("main");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("古籍条文");
    await expect(main.getByTestId("lore-count")).toHaveText(`共 ${shown.length} 条`);
    await expect(main.getByTestId("lore-item")).toHaveCount(shown.length);

    const target = shown[0];
    await main.locator(`a[href="/cat/lore/${target.id}"]`).click();
    await expect(page).toHaveURL(new RegExp(`/cat/lore/${target.id}$`));
    await expect(page.locator("main").getByTestId("lore-quote")).toHaveText(target.quote);
    await page.locator("main").getByRole("link", { name: "返回古籍条文" }).click();
    await expect(page).toHaveURL(/\/cat\/lore$/);
  });

  test("隐藏与贬义条目没有页面，原文也不出现在总表里", async ({ page }) => {
    const h = hidden[0];
    const res = await page.goto(`/cat/lore/${h.id}`);
    expect(res?.status()).toBe(404);
    await page.goto("/cat/lore");
    await expect(page.locator("main")).not.toContainText(h.quote);
  });

  test("请求外域为 0，没有 JS 报错，手机宽度不横向滚动", async ({ page, baseURL }) => {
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
    for (const p of ["/cat/lore", `/cat/lore/${shown[0].id}`]) {
      await page.goto(p, { waitUntil: "networkidle" });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${p} 横向溢出`).toBeLessThanOrEqual(0);
    }
    expect(external).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("结果页的引文里有「查看条目页」，点进去是同一条原文", async ({ page }) => {
    const s = catFixtures.exact;
    await mockApi(page, s);
    await page.goto(`/cat/r/${s.id}`);
    const cite = s.reading.citations[0];
    const first = page.locator("main").getByTestId("citation-quote").first();
    await page.locator("#reading details").first().locator("summary").click(); // 盘面表下另有「十神、纳音是什么？」的 details，引文的只在解读卡里
    await expect(first).toHaveText(cite.quote);
    await page.locator("main").getByRole("link", { name: "查看条目页" }).first().click();
    await expect(page).toHaveURL(new RegExp(`/cat/lore/${cite.id}$`));
    await expect(page.locator("main").getByTestId("lore-quote")).toHaveText(cite.quote);
  });
});
