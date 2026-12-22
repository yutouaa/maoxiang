import { expect, test, type Page } from "@playwright/test";
import { makeJpeg } from "./support/photos";

async function answerAll(page: Page, option: 0 | 1) {
  for (let i = 1; i <= 12; i++) {
    await expect(page.getByTestId("quiz-question")).toContainText(`第 ${i} 题`);
    await page.getByTestId("quiz-option").nth(option).click();
  }
}

test("从首页进测试，答完出认定书，放照片在本机合成且照片不上传", async ({ page }) => {
  // 要答三遍题，中间还要下载抠图模型
  test.slow();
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

  // 换花色只在浏览器里换图，认定书跟着变
  const before = await image.getAttribute("src");
  await page.getByRole("button", { name: "三花" }).click();
  await expect(page.getByRole("button", { name: "三花" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => image.getAttribute("src")).not.toBe(before);
  await expect(image).toHaveAttribute("data-composed", "false");

  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && !r.url().startsWith("blob:")) sent.push(r.url());
  });
  await page.getByTestId("photo-input").setInputFiles(await makeJpeg(page, { width: 800, height: 600, name: "pet.jpg" }));
  // 第一次要下载抠图模型，多等一会儿
  await expect(image).toHaveAttribute("data-composed", "true", { timeout: 60_000 });
  expect(sent).toEqual([]);

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "保存认定书" }).click();
  expect((await download).suggestedFilename()).toBe("maoxiang-infp.png");

  // 照片记在「团子」名下：给另一只测，认定书上不会坐着团子
  const retake = async (name: string) => {
    await page.getByRole("button", { name: "重新测" }).click();
    await page.getByLabel("它叫什么").fill(name);
    await page.getByRole("button", { name: "开始测" }).click();
    await answerAll(page, 1);
    await expect(image).toBeVisible();
  };
  await retake("年糕");
  await expect(image).toHaveAttribute("data-composed", "false");
  await expect(page.getByRole("button", { name: "三花" })).toBeVisible();

  // 换回团子又认得出来；删掉之后回到花色照片
  await retake("团子");
  await expect(image).toHaveAttribute("data-composed", "true");
  await page.getByRole("button", { name: "删掉照片" }).click();
  await expect(image).toHaveAttribute("data-composed", "false");
  await expect(page.getByRole("button", { name: "三花" })).toBeVisible();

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
