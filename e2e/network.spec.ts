import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { catFixtures } from "./support/fixtures";
import { mockApi } from "./support/mock-api";

/**
 * T2-5 弱网：用 CDP 的 Network.emulateNetworkConditions 限速（只有 Chromium 支持，所以只跑 phone-large）。
 * 档位取 Chrome DevTools 的「Fast 3G」：下行 1.6 Mbps、上行 750 Kbps、往返 562.5 ms。
 * 本地回环服务器本来几乎零延迟，限速后才看得到「加载中」「推演中」这些状态在慢网下是否体面。
 */
const exact = catFixtures.exact;
const NOW = new Date("2026-12-10T04:00:00Z");

const FAST_3G = { offline: false, latency: 562.5, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };

async function throttle(context: BrowserContext, page: Page, cond = FAST_3G) {
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", cond);
  return cdp;
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
});

test("Fast 3G：输入页在 15 秒内可用（表单画出来、能输入），并记录首屏用时与传输量", async ({ page, context }, info) => {
  await throttle(context, page);
  let bytes = 0;
  page.on("response", async (r) => {
    const len = Number(r.headers()["content-length"] ?? 0);
    bytes += Number.isFinite(len) ? len : 0;
  });
  const t0 = Date.now();
  await page.goto("/cat", { waitUntil: "domcontentloaded" });
  await expect(page.getByLabel("猫名")).toBeVisible({ timeout: 15_000 });
  await page.getByLabel("猫名").fill("雪团");
  const ms = Date.now() - t0;
  await expect(page.getByLabel("猫名")).toHaveValue("雪团");
  info.annotations.push({ type: "Fast 3G 输入页可用用时", description: `${ms} ms，已知传输 ${(bytes / 1024).toFixed(0)} KB（有 content-length 的响应）` });
  expect(ms).toBeLessThan(15_000);
});

test("Fast 3G：结果页先显示加载态，记录到了再换成盘面；加载态对读屏标了 aria-busy", async ({ page, context }) => {
  await mockApi(page, exact);
  // 后注册的路由先生效：把取记录的请求拖到 2.5 秒后，再交给上面的模拟
  await page.route(`**/api/cat/readings/${exact.id}`, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await new Promise((r) => setTimeout(r, 2500));
    return route.fallback();
  });
  await throttle(context, page);
  await page.goto(`/cat/r/${exact.id}`, { waitUntil: "domcontentloaded" });
  const loading = page.locator('main [aria-busy="true"]');
  await expect(loading).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("main h1")).toHaveText("雪团的命盘", { timeout: 20_000 });
  await expect(loading).toHaveCount(0);
});

test("Fast 3G：解读流慢慢到，「推演中」一直可见，到齐后换成完整内容", async ({ page, context }) => {
  await mockApi(page, exact, { record: { ...exact.record, status: "draft", features: exact.features, lore: exact.lore, reading: null }, readingDelayMs: 3000 });
  await throttle(context, page);
  await page.goto(`/cat/r/${exact.id}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "生成解读" }).click({ timeout: 20_000 });
  await expect(page.locator("#reading").getByText("推演中…")).toBeVisible();
  await expect(page.locator("#reading [data-basis]").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("share-card-panel")).toBeVisible();
});

test.describe("断网与恢复", () => {
  async function fillForm(page: Page) {
    await page.getByLabel("猫名").fill("雪团");
    await page.getByLabel("出生日期：年").selectOption("2024");
    await page.getByLabel("出生日期：月").selectOption("5");
    await page.getByLabel("出生日期：日").selectOption("20");
    await page.getByText("母", { exact: true }).click();
  }

  test("提交时断网：提示「网络不通」，按钮恢复可点，已填的内容还在；网络回来后再点即可起盘", async ({ page }) => {
    let online = false;
    await mockApi(page, exact, { record: { ...exact.record, status: "draft", features: null, lore: null, reading: null } });
    // 后注册的先生效：断网时直接掐掉请求，联网后交给上面的模拟
    await page.route("**/api/cat/readings", async (route) => {
      if (!online) return route.abort("internetdisconnected");
      return route.fallback();
    });
    await page.goto("/cat", { waitUntil: "networkidle" });
    await fillForm(page);
    await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
    await expect(page.locator("main").getByRole("alert").first()).toContainText("网络不通，请检查网络后再试。");
    await expect(page.getByRole("button", { name: "起盘 · 立三柱" })).toBeEnabled();
    await expect(page.getByLabel("猫名")).toHaveValue("雪团");

    online = true;
    await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
    await expect(page).toHaveURL(new RegExp(`/cat/r/${exact.id}$`));
  });

  test("取记录时断网：显示错误与「重试」，网络回来后点重试即可看到盘面", async ({ page }) => {
    let online = false;
    await mockApi(page, exact);
    await page.route(`**/api/cat/readings/${exact.id}`, async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      if (!online) return route.abort("internetdisconnected");
      return route.fallback();
    });
    await page.goto(`/cat/r/${exact.id}`);
    await expect(page.locator("main").getByRole("alert")).toContainText("网络不通，请检查网络后再试。");
    online = true;
    await page.getByRole("button", { name: "重试" }).click();
    await expect(page.locator("main h1")).toHaveText("雪团的命盘");
  });

  test("解读途中断网：提示可读的错误，可重试，不留下半截内容", async ({ page }) => {
    let online = true;
    await mockApi(page, exact, { record: { ...exact.record, status: "draft", features: exact.features, lore: exact.lore, reading: null } });
    await page.route(`**/api/cat/readings/${exact.id}/reading`, async (route) => {
      if (!online) return route.abort("internetdisconnected");
      return route.fallback();
    });
    await page.goto(`/cat/r/${exact.id}`);
    online = false;
    await page.getByRole("button", { name: "生成解读" }).click();
    await expect(page.locator("#reading").getByRole("alert")).toContainText("网络不通");
    await expect(page.locator("#reading [data-basis]")).toHaveCount(0);
    online = true;
    await page.locator("#reading").getByRole("button", { name: "重试" }).click();
    await expect(page.locator("#reading [data-basis]").first()).toBeVisible();
  });
});
