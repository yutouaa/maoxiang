import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { waitForCode } from "./support/sms-outbox";

// 账号页的真实流程：浏览器里填手机号、取假短信写到文件里的验证码、登录、看结果、收进账号、删除、退出、注销。
// 每个用例用自己的号码（冷却与号码日限按号码算，互不干扰）。手机排版与无障碍扫描在 mobile.spec / a11y.spec 的走查清单里。
const json = { "content-type": "application/json" };
const LOCAL_KEY = "maoxiang.readings.v1";

async function createAnonymous(request: APIRequestContext, name: string) {
  const res = await request.post("/api/cat/readings", {
    headers: json,
    data: { schemaVersion: 1, species: "cat", name, sex: "female", birth: { mode: "exact", year: 2021, month: 6, day: 15 } },
  });
  expect(res.status()).toBe(200);
  return (await res.json()) as { id: string; deleteToken: string };
}

/** 在账号页走完「填号码 → 取验证码 → 登录」 */
async function login(page: Page, phone: string) {
  await page.goto("/account");
  await page.getByLabel("手机号", { exact: true }).fill(phone);
  await page.getByRole("button", { name: "获取验证码" }).click();
  await expect(page.getByText(`验证码已发送到 ${phone.slice(0, 3)}****${phone.slice(7)}`)).toBeVisible();
  const code = await waitForCode(phone);
  await page.locator('input[name="code"]').fill(code);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByTestId("account-phone")).toHaveText(`${phone.slice(0, 3)}****${phone.slice(7)}`);
}

test.describe("账号页", () => {
  test("登录 → 刷新仍在登录 → 退出", async ({ page }) => {
    await login(page, "13700001001");
    await expect(page.getByText("账号名下还没有结果")).toBeVisible();

    await page.reload();
    await expect(page.getByTestId("account-phone")).toHaveText("137****1001");

    await page.getByRole("button", { name: "退出登录" }).click();
    await expect(page.getByText("已退出登录。")).toBeVisible();
    await expect(page.getByLabel("手机号", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("手机号", { exact: true })).toBeVisible();
  });

  test("号码格式不对、验证码不对：给出中文提示，不离开当前一步", async ({ page }) => {
    await page.goto("/account");
    await page.getByLabel("手机号", { exact: true }).fill("12345");
    await page.getByRole("button", { name: "获取验证码" }).click();
    await expect(page.locator("main").getByRole("alert")).toContainText("11 位");
    await expect(page.getByLabel("手机号", { exact: true })).toBeFocused();

    await page.getByLabel("手机号", { exact: true }).fill("137 0000 1002");
    await page.getByRole("button", { name: "获取验证码" }).click();
    await expect(page.locator('input[name="code"]')).toBeFocused();
    const real = await waitForCode("13700001002");
    await page.locator('input[name="code"]').fill(real === "000000" ? "111111" : "000000");
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.locator("main").getByRole("alert")).toContainText("验证码");
    // 错了之后输入框清空并留在原地，可以接着填；「换号码」回到第一步
    await expect(page.locator('input[name="code"]')).toHaveValue("");
    await page.getByRole("button", { name: "换号码" }).click();
    await expect(page.getByLabel("手机号", { exact: true })).toBeFocused();
  });

  test("重新获取在冷却内不能点：按钮标出倒计时", async ({ page }) => {
    await page.goto("/account");
    await page.getByLabel("手机号", { exact: true }).fill("13700001003");
    await page.getByRole("button", { name: "获取验证码" }).click();
    const resend = page.getByRole("button", { name: /重新获取（\d+ 秒）/ });
    await expect(resend).toBeVisible();
    await expect(resend).toHaveAttribute("aria-disabled", "true");
  });

  test("已在别人名下的结果：说明一次、不再提示，本机记录保留", async ({ page, request }) => {
    const mine = await createAnonymous(request, "阿橘");
    const list = [{ ...mine, species: "cat", name: "阿橘", createdAt: new Date().toISOString() }];
    await page.addInitScript(
      ([key, value]) => {
        if (!window.localStorage.getItem(key)) window.localStorage.setItem(key, JSON.stringify(value));
      },
      [LOCAL_KEY, list] as const,
    );
    // 先由一个账号收走，退出后换另一个账号在同一台设备上再收
    await login(page, "13700001008");
    await page.getByTestId("claim-local").click();
    await expect(page.getByText("已把 1 条结果收进账号")).toBeVisible();
    await page.getByRole("button", { name: "退出登录" }).click();
    await login(page, "13700001009");
    await page.getByTestId("claim-local").click();
    await expect(page.getByText("1 条已经在别的账号名下")).toBeVisible();
    await expect(page.getByTestId("claim-local")).toHaveCount(0);

    await page.reload();
    await expect(page.getByText("账号名下还没有结果")).toBeVisible();
    await expect(page.getByTestId("claim-local")).toHaveCount(0);
    const left = await page.evaluate((key) => (JSON.parse(window.localStorage.getItem(key) ?? "[]") as { id: string }[]).map((r) => r.id), LOCAL_KEY);
    expect(left).toEqual([mine.id]);
  });

  test("本机记着的匿名结果：登录后收进账号，再逐条删除", async ({ page, request }) => {
    const a = await createAnonymous(request, "阿墨");
    const b = await createAnonymous(request, "阿雪");
    // 一条服务端早没有的（编号对不上）：认领结果是 gone，本机清掉
    const stale = { id: "never-existed-0000000000", species: "cat", name: "旧的", deleteToken: "x".repeat(24), createdAt: new Date().toISOString() };
    await page.addInitScript(
      ([key, list]) => {
        if (!window.localStorage.getItem(key)) window.localStorage.setItem(key, JSON.stringify(list));
      },
      [
        LOCAL_KEY,
        [
          { ...a, species: "cat", name: "阿墨", createdAt: new Date().toISOString() },
          { ...b, species: "cat", name: "阿雪", createdAt: new Date().toISOString() },
          stale,
        ],
      ] as const,
    );

    await login(page, "13700001004");
    await expect(page.getByText("本机还有没收进账号的结果")).toBeVisible();
    await page.getByTestId("claim-local").click();
    await expect(page.getByText("已把 2 条结果收进账号")).toBeVisible();
    await expect(page.getByText("1 条已过期或已删除")).toBeVisible();
    await expect(page.getByTestId("my-reading")).toHaveCount(2);
    await expect(page.getByTestId("claim-local")).toHaveCount(0);

    const left = await page.evaluate((key) => (JSON.parse(window.localStorage.getItem(key) ?? "[]") as { id: string }[]).map((r) => r.id), LOCAL_KEY);
    expect(left.sort()).toEqual([a.id, b.id].sort());

    // 删一条：两步确认，Esc 能取消
    await page.getByRole("button", { name: "删除「阿墨」的结果" }).click();
    await expect(page.getByRole("button", { name: "不删了" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "删除「阿墨」的结果" })).toBeFocused();

    await page.getByRole("button", { name: "删除「阿墨」的结果" }).click();
    await page.getByRole("button", { name: "确认删除" }).click();
    await expect(page.getByTestId("my-reading")).toHaveCount(1);
    await expect(page.getByRole("heading", { name: "我的结果" })).toBeFocused();
    expect((await request.get(`/api/cat/readings/${a.id}`)).status()).toBe(404);
    const after = await page.evaluate((key) => (JSON.parse(window.localStorage.getItem(key) ?? "[]") as { id: string }[]).map((r) => r.id), LOCAL_KEY);
    expect(after).toEqual([b.id]);
  });

  test("登录后新生成的结果自动记在账号名下，「查看」能打开", async ({ page }) => {
    await login(page, "13700001005");
    const created = await page.request.post("/api/cat/readings", {
      headers: json,
      data: { schemaVersion: 1, species: "cat", name: "阿福", sex: "male", birth: { mode: "exact", year: 2022, month: 3, day: 9 } },
    });
    const { id } = (await created.json()) as { id: string };

    await page.reload();
    const row = page.getByTestId("my-reading").filter({ hasText: "阿福" });
    await expect(row).toBeVisible();
    await expect(row).toContainText("未生成解读");
    await row.getByRole("link", { name: "查看「阿福」的结果" }).click();
    await expect(page).toHaveURL(new RegExp(`/cat/r/${id}$`));
  });

  test("注销账号：两步确认，账号与名下结果都没了，再登录是一个新账号", async ({ page }) => {
    await login(page, "13700001006");
    const created = await page.request.post("/api/cat/readings", {
      headers: json,
      data: { schemaVersion: 1, species: "cat", name: "阿花", sex: "female", birth: { mode: "exact", year: 2020, month: 8, day: 1 } },
    });
    const { id } = (await created.json()) as { id: string };
    expect((await page.request.get(`/api/cat/readings/${id}`)).status()).toBe(200);

    await page.getByRole("button", { name: "注销账号" }).click();
    await expect(page.getByRole("alertdialog")).toContainText("无法恢复");
    await expect(page.getByRole("button", { name: "不注销了" })).toBeFocused();
    await page.getByRole("button", { name: "确认注销" }).click();

    await expect(page.getByText("账号已注销，名下的结果也都删除了。")).toBeVisible();
    await expect(page.getByLabel("手机号", { exact: true })).toBeVisible();
    expect((await page.request.get(`/api/cat/readings/${id}`)).status()).toBe(404);
    expect((await (await page.request.get("/api/auth/session")).json()).user).toBeNull();
  });

  test("页头在每个页面都有「账号」入口", async ({ page }) => {
    for (const path of ["/", "/cat"]) {
      await page.goto(path);
      await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "账号" }).click();
      await expect(page).toHaveURL(/\/account$/);
      await expect(page.getByRole("heading", { level: 1, name: "账号" })).toBeVisible();
    }
  });
});
