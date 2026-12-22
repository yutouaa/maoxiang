import { expect, test, type Page } from "@playwright/test";
import { makeJpeg } from "./support/photos";

async function answerAll(page: Page, option: 0 | 1) {
  for (let i = 1; i <= 12; i++) {
    await expect(page.getByTestId("quiz-question")).toContainText(`第 ${i} 题`);
    await page.getByTestId("quiz-question").locator("button.choice").nth(option).click();
  }
}

test("从首页进测试，答完出认定书，放照片在本机合成且照片不上传", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "看看你的猫是 i 猫还是 e 猫" }).click();
  await expect(page).toHaveURL(/\/cat\/quiz$/);
  await page.waitForLoadState("networkidle");

  await page.getByLabel("它叫什么").fill("团子");
  await page.getByRole("button", { name: "开始测" }).click();
  await answerAll(page, 1);

  await expect(page.getByRole("heading", { name: "团子是只 i 猫" })).toBeFocused();
  await expect(page.getByTestId("quiz-title")).toHaveText("梦里诗人");
  await expect(page.getByTestId("quiz-code")).toHaveText("INFP");
  const image = page.getByTestId("quiz-certificate");
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(1080);

  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && !r.url().startsWith("blob:")) sent.push(r.url());
  });
  await page.getByTestId("photo-input").setInputFiles(await makeJpeg(page, { width: 800, height: 600, name: "pet.jpg" }));
  await expect(image).toHaveAttribute("data-composed", "true");
  expect(sent).toEqual([]);

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "保存认定书" }).click();
  expect((await download).suggestedFilename()).toBe("maoxiang-infp.png");

  await page.getByRole("button", { name: "重新测" }).click();
  await expect(page.getByLabel("它叫什么")).toHaveValue("团子");
});

test("上一题可以改答案", async ({ page }) => {
  await page.goto("/cat/quiz");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "开始测" }).click();
  await page.getByRole("button", { name: "凑上去闻一闻" }).click();
  await page.getByRole("button", { name: "上一题" }).click();
  await expect(page.getByRole("button", { name: "凑上去闻一闻" })).toHaveAttribute("aria-pressed", "true");
});

test("出图失败时给出中文提示，可以再试", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/cat/quiz/card", async (route) => {
    if (++calls === 1) return route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ error: { code: "rate_limited", message: "请求太频繁了，请稍后再试。" } }) });
    return route.continue();
  });
  await page.goto("/cat/quiz");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "开始测" }).click();
  await answerAll(page, 0);
  await expect(page.locator("main").getByRole("alert")).toContainText("请求太频繁了");
  await page.getByRole("button", { name: "再试一次" }).click();
  await expect(page.getByTestId("quiz-certificate")).toBeVisible();
});

test("接口：伪造答案被拒，正常请求回 PNG", async ({ request }) => {
  const bad = await request.post("/api/cat/quiz/card", { data: { answers: [1] } });
  expect(bad.status()).toBe(400);
  const ok = await request.post("/api/cat/quiz/card", { data: { name: "团子", answers: Array(12).fill(0) } });
  expect(ok.status()).toBe(200);
  expect(ok.headers()["content-type"]).toBe("image/png");
});
