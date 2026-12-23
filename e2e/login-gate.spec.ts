import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { makeJpeg } from "./support/photos";
import { waitForCode } from "./support/sms-outbox";

// 「起盘和照片识别要先登录」：跑在开着这道闸的第二台服务器上（playwright.config.ts）。
// 其余 e2e 都在免登录的那台上，这里只管闸本身：原地弹框、登录后接着做、填过的东西不丢、分享链接不用登录；
// 以及只有登录后才有的点数：送 15 点、解读扣 10 点、不够时怎么说。
test.use({ baseURL: `http://127.0.0.1:${Number(process.env.E2E_PORT ?? 3100) + 1}` });

/** 同一个号码两次发码有冷却：每个项目、每个用例各用各的号码 */
const phoneFor = (info: TestInfo, n: number) => `1390000${String(info.workerIndex % 100).padStart(2, "0")}${info.project.name.startsWith("webkit") ? 1 : 0}${n}`;

async function fillForm(page: Page, name: string) {
  await page.getByLabel("猫名").fill(name);
  await page.getByText("母", { exact: true }).click();
  await page.getByLabel("出生日期：年").selectOption("2021");
  await page.getByLabel("出生日期：月").selectOption("6");
  await page.getByLabel("出生日期：日").selectOption("15");
}

async function loginInDialog(page: Page, phone: string) {
  const dialog = page.getByRole("dialog", { name: "先登录，再继续" });
  await dialog.getByLabel("手机号", { exact: true }).fill(phone);
  await dialog.getByRole("button", { name: "获取验证码" }).click();
  // 等到第二步出现再取码：发码接口已经返回，文件里最后一条才是这次的（文件跨运行累积，同号的旧码还在里面）
  await expect(dialog.locator('input[name="code"]')).toBeVisible();
  const code = await waitForCode(phone);
  await dialog.locator('input[name="code"]').fill(code);
  await dialog.getByRole("button", { name: "登录", exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

test("没登录起盘：原地弹出登录框，登录后接着起盘，填过的名字和选的照片都还在", async ({ page }, info) => {
  await page.goto("/cat");
  await fillForm(page, "雪团");
  const photo = await makeJpeg(page, { width: 640, height: 480 });
  await page.locator('input[type="file"]').first().setInputFiles(photo);
  await expect(page.getByRole("img").first()).toBeVisible();

  await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
  const dialog = page.getByRole("dialog", { name: "先登录，再继续" });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/cat$/);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);

  const uploaded = page.waitForResponse((r) => r.url().endsWith("/photo") && r.request().method() === "POST");
  await loginInDialog(page, phoneFor(info, 1));
  await expect(page).toHaveURL(/\/cat\/r\//);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("雪团");
  expect((await uploaded).status()).toBe(200);
});

test("先不登录：框关掉，填过的内容还在，什么也没建；再点起盘又弹出", async ({ page }) => {
  let created = 0;
  page.on("response", (r) => {
    if (r.url().endsWith("/readings") && r.status() === 200) created++;
  });
  await page.goto("/cat");
  await fillForm(page, "阿墨");
  const submit = page.getByRole("button", { name: "起盘 · 立三柱" });
  await submit.click();
  const dialog = page.getByRole("dialog", { name: "先登录，再继续" });
  await dialog.getByRole("button", { name: "先不登录" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("猫名")).toHaveValue("阿墨");
  await expect(submit).toBeEnabled();

  await submit.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(created).toBe(0);
});

test("结果页：登录失效后点生成解读会弹框，登录完接着生成；分享链接打开不用登录", async ({ page, browser }, info) => {
  await page.goto("/cat");
  await fillForm(page, "阿橘");
  await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
  await loginInDialog(page, phoneFor(info, 2));
  await expect(page).toHaveURL(/\/cat\/r\//);

  await page.context().clearCookies();
  await page.getByRole("button", { name: "生成解读" }).filter({ visible: true }).first().click();
  await expect(page.getByRole("dialog", { name: "先登录，再继续" })).toBeVisible();
  await loginInDialog(page, phoneFor(info, 3));
  await expect(page.locator("#reading h3").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#reading").getByRole("button", { name: "重试" })).toHaveCount(0);

  // 另一个没登录、本机什么都没记的浏览器打开同一个链接
  const visitor = await browser.newContext();
  const other = await visitor.newPage();
  await other.goto(page.url());
  await expect(other.getByRole("heading", { level: 1 })).toContainText("阿橘");
  await expect(other.getByRole("dialog")).toHaveCount(0);
  await visitor.close();
});

test("开了测试登录开关：结果页原地弹框，登录后出认定书，答过的题还在", async ({ page }, info) => {
  await page.goto("/cat/quiz");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("它叫什么").fill("团子");
  await page.getByRole("button", { name: "开始测" }).click();
  for (let i = 0; i < 12; i++) await page.getByTestId("quiz-option").first().click();

  await expect(page.getByTestId("quiz-certificate")).toHaveCount(0);
  await page.getByTestId("quiz-result").getByRole("button", { name: "登录", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "先登录，再继续" });
  await expect(dialog).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);

  await loginInDialog(page, phoneFor(info, 7));
  await expect(page.getByTestId("quiz-certificate")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 }).first()).toContainText("团子");
  await expect(page).toHaveURL(/\/cat\/quiz$/);
});

test("点数：起盘前就有 15 点，解读用掉 10 点，剩 5 点时起盘前就提示，账号页能看明细", async ({ page }, info) => {
  await page.goto("/cat");
  await expect(page.getByTestId("credit-hint")).toHaveText("解读一次用 10 点，第一次登录送 15 点。");
  await fillForm(page, "豆花");
  await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
  await loginInDialog(page, phoneFor(info, 4));
  await expect(page).toHaveURL(/\/cat\/r\//);
  await expect(page.getByTestId("credit-hint")).toHaveText("解读一次用 10 点，你有 15 点。没写成会自动退回。");

  await page.getByRole("button", { name: "生成解读" }).filter({ visible: true }).first().click();
  await expect(page.getByTestId("credit-receipt")).toHaveText("这篇解读用了 10 点，你还有 5 点。", { timeout: 15_000 });
  await page.reload();
  await expect(page.locator("#reading [data-basis]").first()).toBeVisible();

  await page.goto("/cat");
  const form = page.getByRole("form");
  await expect(form.getByRole("status").filter({ hasText: "点数不够了" })).toContainText("你还有 5 点");
  await fillForm(page, "豆花");
  await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
  await expect(form.getByRole("alert")).toContainText("点数不够：解读一次要 10 点，现在还有 5 点。");
  await expect(page).toHaveURL(/\/cat$/);
  await expect(page.getByLabel("猫名")).toHaveValue("豆花");

  await page.getByRole("link", { name: "看点数明细" }).click();
  await expect(page.getByTestId("credit-balance")).toHaveText("5 点");
  await page.getByText("最近的明细").click();
  await expect(page.getByTestId("credit-entries").getByRole("listitem")).toHaveText([/「豆花」生成解读.*−10余 5/, /新账号赠送.*\+15余 15/]);
});
