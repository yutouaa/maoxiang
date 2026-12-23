import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { catFixtures } from "./support/fixtures";
import { makeJpeg } from "./support/photos";

// 两条真记录：走真实的起盘接口，合盘页和出图接口读到的就是它们
async function createPets(request: APIRequestContext) {
  const pets = [];
  for (const [name, year, month, day] of [["团子", 2020, 3, 4], ["年糕", 2021, 7, 19]] as const) {
    const res = await request.post("/api/cat/readings", { data: { ...catFixtures.exact.input, name, birth: { mode: "exact", year, month, day } } });
    expect(res.status()).toBe(200);
    const { id, deleteToken } = (await res.json()) as { id: string; deleteToken: string };
    pets.push({ id, deleteToken, species: "cat", name, createdAt: new Date().toISOString() });
  }
  return pets;
}

const remember = (page: Page, pets: unknown[]) => page.addInitScript((list) => window.localStorage.setItem("maoxiang.readings.v1", JSON.stringify(list)), pets);

const width = (page: Page) => page.getByTestId("hepan-card").evaluate((el) => (el as HTMLImageElement).naturalWidth);

test("没起过盘时先引去起盘", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "两只猫合不合？" }).click();
  await expect(page).toHaveURL(/\/cat\/hepan$/);
  await expect(page.getByText("要先给两只猫起过盘，才能合盘。")).toBeVisible();
  await expect(page.getByRole("link", { name: "去起盘" })).toHaveAttribute("href", "/cat");
});

test("挑两只合盘，再排座次；放的照片不上传", async ({ page, request }) => {
  // 要下载抠图模型
  test.slow();
  await remember(page, await createPets(request));
  await page.goto("/cat/hepan");

  await page.getByRole("button", { name: "团子", exact: true }).click();
  await page.getByRole("button", { name: "年糕", exact: true }).click();
  await expect(page.getByTestId("hepan-pet")).toHaveCount(2);

  const sent: { url: string; body: string }[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && !r.url().startsWith("blob:")) sent.push({ url: new URL(r.url()).pathname, body: r.postData() ?? "" });
  });
  const first = page.getByTestId("hepan-pet").first();
  await first.getByTestId("photo-input").setInputFiles(await makeJpeg(page, { width: 800, height: 600, name: "pet.jpg" }));
  // 抠好（或裁好）之后花色签收起来
  await expect(first.getByRole("button", { name: "三花" })).toHaveCount(0, { timeout: 60_000 });
  expect(sent).toEqual([]);

  await page.getByRole("button", { name: "合一合" }).click();
  await expect(page.getByTestId("hepan-result")).toContainText("谁让着谁");
  await expect.poll(() => width(page)).toBe(1080);
  expect(sent.map((s) => s.url)).toEqual(["/api/cat/hepan/card"]);
  expect(sent[0].body).not.toContain("data:");
  expect(sent[0].body.length).toBeLessThan(300);

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "保存图片" }).click();
  expect((await download).suggestedFilename()).toBe("maoxiang-hepan-pair.png");

  await page.getByRole("button", { name: "重新挑" }).click();
  await page.getByRole("button", { name: "家里谁当家" }).click();
  await expect(page.getByTestId("hepan-pet")).toHaveCount(2);
  await page.getByRole("button", { name: "排座次" }).click();
  await expect(page.getByText("每只的三道题都要选。")).toBeVisible();
  for (const [i, option] of [[0, "只吃自己那碗"], [0, "它不跟别人争"], [0, "它先让开"], [1, "凑过去抢两口"], [1, "总是它占着"], [1, "它不让路"]] as const) {
    await page.getByTestId("hepan-pet").nth(i).getByRole("button", { name: option }).click();
  }
  await page.getByRole("button", { name: "排座次" }).click();
  await expect(page.getByTestId("hepan-result").getByRole("listitem").first()).toContainText("当家的");
  await expect(page.getByTestId("hepan-result").getByRole("listitem").first()).toContainText("年糕");
  await expect.poll(() => width(page)).toBe(1080);
  await expect(page.getByTestId("hepan-card")).toHaveAttribute("alt", "座次图：年糕当家的，团子老好猫。");
});
