import { expect, test, type Page } from "@playwright/test";
import { catFixtures } from "./support/fixtures";
import { mockApi } from "./support/mock-api";

/** 平板自己的版式（docs/frontend.md「版式」）。不溢出、触控够大这些通用的，mobile.spec 在平板上也跑一遍，这里只管「地方够宽时怎么排」 */
const exact = catFixtures.exact;
const LANDSCAPE = { width: 1180, height: 820 };

async function box(page: Page, selector: string) {
  const b = await page.locator(selector).first().boundingBox();
  expect(b, selector).not.toBeNull();
  return b!;
}

test("竖放：盘面分左右两半，三柱在左、五行在右；正文左右与页头对齐", async ({ page }) => {
  await mockApi(page, exact);
  await page.goto(`/cat/r/${exact.id}`);
  await page.locator("#chart").waitFor();
  const table = await box(page, "#chart table");
  const side = await box(page, ".chart-side");
  expect(side.x).toBeGreaterThanOrEqual(table.x + table.width);
  expect(Math.abs(side.y - table.y)).toBeLessThan(24);
  const [logo, card] = [await box(page, ".site-header nav"), await box(page, "#chart")];
  expect(Math.abs(card.x - logo.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(card.x + card.width - (logo.x + logo.width))).toBeLessThanOrEqual(1);
});

test("竖放：分享卡在左、保存按钮在右", async ({ page }) => {
  await mockApi(page, exact);
  await page.goto(`/cat/r/${exact.id}`);
  const panel = page.getByTestId("share-card-panel");
  await panel.scrollIntoViewIfNeeded();
  const card = (await panel.getByTestId("share-card-image").boundingBox())!;
  const save = (await panel.getByRole("link", { name: "保存卡片" }).boundingBox())!;
  expect(save.x).toBeGreaterThan(card.x + card.width);
});

test("横放：左栏不在栏里再滚一次，跟着页面往上走，底边露出来就停住", async ({ page }) => {
  await page.setViewportSize(LANDSCAPE);
  await mockApi(page, exact);
  await page.goto(`/cat/r/${exact.id}`);
  const aside = page.locator(".result-aside");
  await page.locator("#reading [data-basis]").first().waitFor();
  await expect(aside).not.toHaveAttribute("tabindex", /.*/);
  await expect(aside).toHaveCSS("overflow-y", "visible");
  // 一开始从头看起
  expect((await box(page, "#chart")).y).toBeGreaterThan(0);
  // 往下读解读：左栏最后一张卡的底边停在屏幕底边上方，一直整块看得见
  await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>("#reading")!;
    window.scrollTo({ top: el.getBoundingClientRect().bottom + window.scrollY - window.innerHeight, behavior: "instant" });
  });
  const flow = await box(page, "#flow");
  expect(flow.y).toBeGreaterThanOrEqual(0);
  expect(flow.y + flow.height).toBeLessThanOrEqual(LANDSCAPE.height);
});
