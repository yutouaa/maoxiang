import { expect, test, type Page } from "@playwright/test";
import type { SessionResponse } from "@/lib/auth/api-paths";
import { catFixtures } from "./support/fixtures";
import { readFixtureEventsText } from "@/fixtures/node";
import type { ReadingRecord } from "@/lib/contracts";
import { mockApi } from "./support/mock-api";
import { makeJpeg } from "./support/photos";

/**
 * 点数在页面上怎么说：余额、不够、已退回。会话接口由这里替答，好摆出各种时机；
 * 真的送点、扣点、拦下走 login-gate.spec（开着登录闸的那台服务器）。
 */
const exact = catFixtures.exact;
const draft: ReadingRecord = { ...exact.record, status: "draft", features: null, lore: null, reading: null };
const user = { id: "u1", phoneMasked: "138****8000", createdAt: "2026-12-10T00:00:00Z" };
const has = (balance: number, pending = false): SessionResponse => ({ enabled: true, methods: ["phone"], user, credits: { balance, pending } });
const loggedOut: SessionResponse = { enabled: true, methods: ["phone"], user: null, credits: { balance: null, pending: false } };

/** 会话接口依次给出这些，最后一个一直用下去 */
async function mockSession(page: Page, answers: SessionResponse[], delayMs = 0) {
  let n = 0;
  await page.route("**/api/auth/session", async (r) => {
    const body = answers[Math.min(n++, answers.length - 1)];
    if (delayMs) await new Promise((done) => setTimeout(done, delayMs));
    await r.fulfill({ json: body }).catch(() => {}); // 页面先走了
  });
}
const SHORT = { error: { code: "insufficient_credits", message: "点数不够：解读一次要 10 点，现在还有 5 点。" } };
const generate = (page: Page) => page.getByRole("button", { name: "生成解读" }).filter({ visible: true }).first().click();

test.describe("起盘页", () => {
  const shortage = (page: Page) => page.getByRole("form").getByRole("status").filter({ hasText: "点数不够了" });

  test("不够一次解读：填表之前就在最上面说", async ({ page }) => {
    await mockSession(page, [has(5)]);
    await page.goto("/cat");
    await expect(shortage(page)).toContainText("解读一次用 10 点，你还有 5 点。3.99 元可得 27 点");
    const [notice, name] = [await shortage(page).boundingBox(), await page.getByLabel("猫名").boundingBox()];
    expect(notice!.y).toBeLessThan(name!.y);
    await expect(page.getByTestId("credit-hint")).toHaveCount(0);
  });

  test("余额回来得晚、已经动手填了：提示放在按钮上面，正在填的那一项不动", async ({ page }) => {
    await mockSession(page, [has(5)], 1200);
    await page.goto("/cat");
    const name = page.getByLabel("猫名");
    await name.fill("豆花");
    const before = await name.boundingBox();
    await expect(shortage(page)).toBeVisible();
    // 表单进场有不到 1px 的缓动，所以留 2px；被提示顶下去是一百多像素
    expect(Math.abs((await name.boundingBox())!.y - before!.y)).toBeLessThan(2);
    expect((await shortage(page).boundingBox())!.y).toBeGreaterThan(before!.y);
    await expect(name).toHaveValue("豆花");
  });

  test("刚离开写到一半的结果页，点数马上要退：不误报「不够」，等退回了再说有多少", async ({ page }) => {
    await mockSession(page, [has(5, true), has(15)]);
    await page.goto("/cat");
    await expect(page.getByTestId("credit-hint")).toHaveText("解读一次用 10 点，你有 15 点。没写成会自动退回。");
    await expect(shortage(page)).toHaveCount(0);
  });

  test("交上去才发现不够：只由报错说一次，填过的都还在", async ({ page }) => {
    await mockSession(page, [has(15), has(5)]);
    await page.route("**/api/cat/readings", (r) => r.fulfill({ status: 402, json: SHORT }));
    await page.goto("/cat");
    await expect(page.getByTestId("credit-hint")).toBeVisible();
    await page.getByLabel("猫名").fill("豆花");
    await page.getByText("只知到家日", { exact: true }).click();
    for (const [label, value] of [["年", "2021"], ["月", "6"], ["日", "15"]]) await page.getByLabel(new RegExp(`：${label}$`)).selectOption(value);
    await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
    await expect(page.getByRole("form").getByRole("alert")).toContainText("现在还有 5 点。3.99 元可得 27 点");
    await expect(page.getByTestId("credit-hint")).toHaveCount(0);
    await expect(shortage(page)).toHaveCount(0);
    await expect(page.getByLabel("猫名")).toHaveValue("豆花");
  });
});

test.describe("结果页", () => {
  test("降级成简版：说明后面写着 10 点已退回，不出现「用了 10 点」", async ({ page }) => {
    await mockApi(page, exact, { record: draft, readingBody: readFixtureEventsText(exact, "degraded") });
    await mockSession(page, [has(15)]);
    await page.goto(`/cat/r/${exact.id}`);
    await expect(page.getByTestId("credit-hint")).toContainText("你有 15 点");
    await generate(page);
    await expect(page.locator("#reading").getByRole("status").filter({ hasText: "10 点已自动退回" })).toBeVisible();
    await expect(page.getByTestId("credit-receipt")).toHaveCount(0);
  });

  test("点了生成才发现不够（另一个页面刚用掉）：只有一条提示，写清还有多少、怎么充值", async ({ page }) => {
    await mockApi(page, exact, { record: draft });
    await page.route("**/api/cat/readings/*/reading", (r) => r.fulfill({ status: 402, json: SHORT }));
    await mockSession(page, [has(15), has(5)]);
    await page.goto(`/cat/r/${exact.id}`);
    await expect(page.getByTestId("credit-hint")).toBeVisible();
    await generate(page);
    await expect(page.locator("#reading").getByRole("alert")).toContainText("现在还有 5 点。3.99 元可得 27 点");
    await expect(page.getByTestId("credit-hint")).toHaveCount(0);
    await expect(page.locator("#reading").getByText("点数不够了")).toHaveCount(0);
  });

  test("传照片时才发现不够：解读那一块的余额跟着更新，不各说各的", async ({ page }) => {
    await mockApi(page, exact, { record: draft });
    await page.route("**/api/cat/readings/*/photo", (r) => r.fulfill({ status: 402, json: SHORT }));
    await mockSession(page, [has(15), has(5)]);
    await page.goto(`/cat/r/${exact.id}`);
    await expect(page.getByTestId("credit-hint")).toContainText("你有 15 点");
    await page.locator('#features input[type="file"]').first().setInputFiles(await makeJpeg(page, { width: 640, height: 480 }));
    await expect(page.locator("#features").getByRole("alert")).toContainText("现在还有 5 点");
    await expect(page.locator("#reading").getByRole("status").filter({ hasText: "点数不够了" })).toContainText("你还有 5 点");
    await expect(page.getByTestId("credit-hint")).toHaveCount(0);
  });

  test("没登录打开自己的草稿：说第一次登录送多少", async ({ page }) => {
    await mockApi(page, exact, { record: draft });
    await mockSession(page, [loggedOut]);
    await page.goto(`/cat/r/${exact.id}`);
    await expect(page.getByTestId("credit-hint")).toHaveText("解读一次用 10 点，第一次登录送 15 点。");
  });
});

test.describe("账号页", () => {
  test("余额先出来、明细后到：下面的「我的结果」不往下跳", async ({ page }) => {
    for (const balance of [5, 15]) {
      await page.unrouteAll();
      await mockSession(page, [has(balance)]);
      await page.route("**/api/account/readings", (r) => r.fulfill({ json: { items: [] } }));
      await page.route("**/api/account/credits", async (r) => {
        await new Promise((done) => setTimeout(done, 800));
        await r.fulfill({ json: { balance, pending: false, entries: [{ id: 1, kind: "signup", delta: 15, balanceAfter: 15, at: user.createdAt, petName: null }] } });
      });
      await page.goto("/account");
      await expect(page.getByTestId("credit-balance")).toHaveText(`${balance} 点`);
      await expect(page.getByText("最近的明细")).toHaveCount(0);
      const mine = page.getByRole("heading", { name: "我的结果" });
      const before = (await mine.boundingBox())!.y;
      await expect(page.getByText("最近的明细")).toBeVisible();
      expect((await mine.boundingBox())!.y).toBe(before);
    }
  });
});
