import { expect, test, type Page } from "@playwright/test";
import type { SessionResponse } from "@/lib/auth/api-paths";
import { catFixtures } from "./support/fixtures";
import type { ReadingRecord } from "@/lib/contracts";
import { mockApi } from "./support/mock-api";
import { makeJpeg } from "./support/photos";

/**
 * 点数在页面上怎么露面：页头右上角安静地放着余额，流程里一个字不提，选好了点提交才弹「点数不够」。
 * 会话接口由这里替答，好摆出各种时机；真的送点、扣点、拦下走 login-gate.spec（开着登录闸的那台服务器）。
 */
const exact = catFixtures.exact;
const draft: ReadingRecord = { ...exact.record, status: "draft", features: null, lore: null, reading: null };
const user = { id: "u1", phoneMasked: "138****8000", createdAt: "2026-12-10T00:00:00Z" };
const has = (balance: number, pending = false): SessionResponse => ({ enabled: true, methods: ["phone"], user, credits: { balance, pending } });
const loggedOut: SessionResponse = { enabled: true, methods: ["phone"], user: null, credits: { balance: null, pending: false } };

/** 会话接口依次给出这些，最后一个一直用下去；返回被问了几次 */
async function mockSession(page: Page, answers: SessionResponse[]) {
  const calls = { count: 0 };
  await page.route("**/api/auth/session", (r) => r.fulfill({ json: answers[Math.min(calls.count++, answers.length - 1)] }));
  return calls;
}
const SHORT = { error: { code: "insufficient_credits", message: "解读一次用 10 点，现在还有 5 点。" } };
const generate = (page: Page) => page.getByRole("button", { name: "生成解读" }).filter({ visible: true }).first().click();

const balance = (page: Page) => page.getByRole("banner").getByRole("button", { name: /^点数余额/ });
const shortage = (page: Page) => page.getByRole("dialog", { name: "点数不够了" });
/** 正文里不许出现的字样：点数、多少点、充值 */
const POINTS = /点数|\d+ ?点|充值/;

async function fillForm(page: Page) {
  await page.getByLabel("猫名").fill("豆花");
  await page.getByText("只知到家日", { exact: true }).click();
  for (const [label, value] of [["年", "2021"], ["月", "6"], ["日", "15"]]) await page.getByLabel(new RegExp(`：${label}$`)).selectOption(value);
}

test.describe("页头右上角", () => {
  test("登录了才有；站内换页不再问、也不闪；点开说每次用多少，Esc、点别处都能收起", async ({ page }) => {
    const calls = await mockSession(page, [has(15)]);
    await page.goto("/cat");
    await expect(balance(page)).toHaveText("点数余额15 点");
    await page.getByRole("banner").getByRole("link", { name: "古籍" }).click();
    await expect(page).toHaveURL(/\/cat\/lore$/);
    await expect(balance(page)).toHaveText("点数余额15 点");
    expect(calls.count).toBe(1);

    const panel = page.getByTestId("credit-panel");
    await balance(page).click();
    await expect(balance(page)).toHaveAttribute("aria-expanded", "true");
    await expect(panel).toContainText("每次解读用 10 点没写成会自动退回");
    await expect(panel).not.toContainText("充值");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(balance(page)).toBeFocused();
    await balance(page).click();
    await page.getByRole("heading", { level: 1 }).click();
    await expect(panel).toHaveCount(0);
  });

  test("没登录、没开点数：什么也不出现，「账号」入口照旧", async ({ page }) => {
    for (const answer of [loggedOut, { ...loggedOut, credits: null }]) {
      await page.unrouteAll();
      const calls = await mockSession(page, [answer]);
      await page.goto("/cat");
      await expect.poll(() => calls.count).toBe(1);
      await page.waitForTimeout(200);
      await expect(balance(page)).toHaveCount(0);
      await expect(page.getByRole("banner").getByRole("link", { name: "账号" })).toBeVisible();
    }
  });

  test("填到一半点开看，填过的不丢；去看明细", async ({ page }) => {
    await mockSession(page, [has(15)]);
    const entries = [{ id: 1, kind: "signup", delta: 15, balanceAfter: 15, at: user.createdAt, petName: null }];
    await page.route("**/api/account/**", (r) => r.fulfill({ json: { items: [], balance: 15, pending: false, entries } }));
    await page.setViewportSize({ width: 390, height: 600 });
    await page.goto("/cat");
    await fillForm(page);
    await balance(page).click();
    await expect(page.getByTestId("credit-panel")).toBeVisible();
    await expect(page.getByLabel("猫名")).toHaveValue("豆花");
    await page.getByRole("link", { name: "看明细" }).click();
    await expect(page).toHaveURL(/\/account#credits$/);
    await expect(page.getByTestId("credit-balance")).toHaveText("15 点");
    // 不用再找、再点：点数那张卡就在眼前，明细已经展开
    await expect(page.getByTestId("credit-entries")).toBeInViewport({ ratio: 1 });
  });

  test("退出登录：余额马上收起", async ({ page }) => {
    await mockSession(page, [has(15)]);
    await page.route("**/api/account/**", (r) => r.fulfill({ json: { items: [], balance: 15, pending: false, entries: [] } }));
    await page.route("**/api/auth/sign-out", (r) => r.fulfill({ json: { ok: true } }));
    await page.goto("/account");
    await expect(balance(page)).toBeVisible();
    await page.getByRole("button", { name: "退出登录" }).click();
    await expect(page.getByText("已退出登录。")).toBeVisible();
    await expect(balance(page)).toHaveCount(0);
  });
});

test.describe("起盘页", () => {
  test("不够也不提、不拦；填好点提交才弹一次，关掉后填过的和照片都在，可以再点", async ({ page }) => {
    await mockSession(page, [has(15), has(5)]);
    await page.route("**/api/cat/readings", (r) => r.fulfill({ status: 402, json: SHORT }));
    await page.goto("/cat");
    await expect(balance(page)).toBeVisible();
    await fillForm(page);
    await page.locator('input[type="file"]').first().setInputFiles(await makeJpeg(page, { width: 640, height: 480 }));
    const thumb = page.getByRole("form").locator('img[src^="blob:"]').first();
    await expect(thumb).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText(POINTS);
    await expect(shortage(page)).toHaveCount(0);

    const submit = page.getByRole("button", { name: "起盘 · 立三柱" });
    for (let i = 0; i < 2; i++) {
      await submit.scrollIntoViewIfNeeded();
      const top = await page.evaluate(() => window.scrollY);
      expect(top).toBeGreaterThan(100);
      await submit.click();
      await expect(shortage(page)).toBeInViewport({ ratio: 1 });
      await expect(shortage(page)).toContainText("解读一次用 10 点，现在还有 5 点。填好的内容和选好的照片都还留着。");
      await expect(shortage(page)).not.toContainText("元");
      await page.getByRole("button", { name: "知道了" }).click();
      await expect(shortage(page)).toHaveCount(0);
      await expect(submit).toBeFocused();
      expect(await page.evaluate(() => window.scrollY)).toBe(top); // 回到原处，没有跳到页顶
    }
    await expect(balance(page)).toHaveText("点数余额5 点");
    await expect(page.getByLabel("猫名")).toHaveValue("豆花");
    await expect(page.getByLabel(/：年$/)).toHaveValue("2021");
    await expect(thumb).toBeVisible();
    await expect(page.getByRole("form").getByRole("alert")).toHaveCount(0);
  });
});

test.describe("结果页", () => {
  test("写完了：正文一个字不提点数，右上角的余额自己变", async ({ page }) => {
    await mockApi(page, exact, { record: draft });
    await mockSession(page, [has(15), has(5)]);
    await page.goto(`/cat/r/${exact.id}`);
    await expect(balance(page)).toHaveText("点数余额15 点");
    await expect(page.getByRole("main")).not.toContainText(POINTS);
    await generate(page);
    await expect(balance(page)).toHaveText("点数余额5 点");
    await expect(page.locator("#reading [data-basis]").first()).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText(POINTS);
  });

  test("余额不够：点「生成解读」才弹，页面留在原处", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await mockApi(page, exact, { record: draft });
    await page.route("**/api/cat/readings/*/reading", (r) => r.fulfill({ status: 402, json: SHORT }));
    await mockSession(page, [has(5)]);
    await page.goto(`/cat/r/${exact.id}`);
    await expect(balance(page)).toHaveText("点数余额5 点");
    await expect(shortage(page)).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 900));
    await generate(page);
    await expect(shortage(page)).toBeInViewport({ ratio: 1 });
    await expect(shortage(page)).toContainText("现在还有 5 点。盘面和面相都还留着。");
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => window.scrollY)).toBe(900);
    await expect(shortage(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "生成解读" }).filter({ visible: true }).first()).toBeEnabled();
  });

  test("余额看着不够、服务端却答应了（刚退回来、这一份已经写好、上次扣过没写完）：接着写，不误弹", async ({ page }) => {
    await mockApi(page, exact, { record: draft });
    await mockSession(page, [has(5)]);
    await page.goto(`/cat/r/${exact.id}`);
    await expect(balance(page)).toHaveText("点数余额5 点");
    await generate(page);
    await expect(page.locator("#reading [data-basis]").first()).toBeVisible();
    await expect(shortage(page)).toHaveCount(0);
  });

  test("点了才发现不够（另一个页面刚用掉）：弹一次，回到没点过的样子，不留报错", async ({ page }) => {
    await mockApi(page, exact, { record: draft });
    await page.route("**/api/cat/readings/*/reading", (r) => r.fulfill({ status: 402, json: SHORT }));
    await mockSession(page, [has(15), has(5)]);
    await page.goto(`/cat/r/${exact.id}`);
    await expect(balance(page)).toHaveText("点数余额15 点");
    await generate(page);
    await expect(shortage(page)).toContainText("现在还有 5 点");
    await page.getByRole("button", { name: "知道了" }).click();
    await expect(page.locator("#reading").getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "生成解读" }).filter({ visible: true }).first()).toBeEnabled();
    await expect(balance(page)).toHaveText("点数余额5 点");
  });
});

test.describe("账号页", () => {
  test("余额先出来、明细后到：下面的「我的结果」不往下跳", async ({ page }) => {
    for (const left of [5, 15]) {
      await page.unrouteAll();
      await mockSession(page, [has(left)]);
      await page.route("**/api/account/readings", (r) => r.fulfill({ json: { items: [] } }));
      await page.route("**/api/account/credits", async (r) => {
        await new Promise((done) => setTimeout(done, 800));
        await r.fulfill({ json: { balance: left, pending: false, entries: [{ id: 1, kind: "signup", delta: 15, balanceAfter: 15, at: user.createdAt, petName: null }] } });
      });
      await page.goto("/account");
      await expect(page.getByTestId("credit-balance")).toHaveText(`${left} 点`);
      await expect(page.getByText("最近的明细")).toHaveCount(0);
      const mine = page.getByRole("heading", { name: "我的结果" });
      const before = (await mine.boundingBox())!.y;
      await expect(page.getByText("最近的明细")).toBeVisible();
      expect((await mine.boundingBox())!.y).toBe(before);
    }
  });
});
