// 画里换成自家的那只：传过照片就换，换不成用默认的，随时能换回；抠出来的图不离开这台设备。
import { expect, test, type Page } from "@playwright/test";
import type { ReadingRecord } from "@/lib/contracts";
import { catFixtures, featuresRejectedFixture } from "./support/fixtures";
import { mockApi } from "./support/mock-api";
import { makeJpeg } from "./support/photos";

const exact = catFixtures.exact;
const NAME = exact.record.input.name;
const draft: ReadingRecord = { ...exact.record, status: "draft", features: null, lore: null, reading: null };

/** 本机「存过抠好的图没有」的标志（components/pet-cutout/store.ts）：没有 → 不知道，'1' → 有，'0' → 一张都没有 */
const STORED = "maoxiang.own-pet.stored";
const storedFlag = (page: Page) => page.evaluate((key) => localStorage.getItem(key), STORED);

/** 直接往本机存一张「抠好的图」，不跑模型：上半透明、下半纯绿的长方形 */
async function saveOwnPet(page: Page, kind: "cutout" | "photo", name?: string, opts: { flag?: boolean } = {}) {
  await page.goto("/cat/about");
  await page.evaluate(
    async ({ kind, name, stored, flag }) => {
      const c = document.createElement("canvas");
      c.width = 200;
      c.height = 240;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#00ff00";
      ctx.fillRect(0, kind === "photo" ? 0 : 60, 200, 240);
      const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/png"));
      await new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("pet-cutout", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("cutouts");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction("cutouts", "readwrite");
          tx.objectStore("cutouts").put({ blob, width: 200, height: 240, kind }, "cat");
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      });
      if (name) localStorage.setItem("maoxiang.own-pet.v1", JSON.stringify({ cat: name }));
      // 直接写库绕过了 store，要像 save() 那样把标志记成 '1'（之前别的页面读过空库的话，标志是 '0'，不改就会跳过库）。
      // flag: false 模拟「有这个标志之前就存过图的老访客」：标志不存在，靠首次读库补上。
      if (flag) localStorage.setItem(stored, "1");
      else localStorage.removeItem(stored);
    },
    { kind, name, stored: STORED, flag: opts.flag !== false },
  );
}

const scene = (page: Page) => page.locator(".pet--scene");
const windowPet = (page: Page) => page.locator(".pet--window");
const headPet = (page: Page) => page.locator(".page-head__pet");

test("没传过照片：画里是默认的那只，也没有多余的提示", async ({ page }) => {
  await page.goto("/");
  await expect(scene(page).locator("img")).toHaveAttribute("src", /^\/pets\//);
  await expect(windowPet(page).locator("img")).toHaveAttribute("src", /^\/pets\//);
  await expect(page.getByTestId("pet-note")).toHaveCount(0);
});

test("没存过抠图的访客：库都不建，之后各页也不再去碰它", async ({ page }) => {
  // 数一数页面里 IndexedDB.open 被调用了几次
  await page.addInitScript(() => {
    const w = window as unknown as { __idbOpens: number };
    w.__idbOpens = 0;
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args: Parameters<IDBFactory["open"]>) {
      w.__idbOpens++;
      return open.apply(this, args);
    };
  });
  const opens = () => page.evaluate(() => (window as unknown as { __idbOpens: number }).__idbOpens);
  const hasDb = () => page.evaluate(async () => (await indexedDB.databases()).some((d) => d.name === "pet-cutout"));

  await page.goto("/");
  await expect(scene(page).locator("img")).toHaveAttribute("src", /^\/pets\//);
  await expect.poll(() => storedFlag(page)).toBe("0");
  expect(await opens()).toBe(0);
  expect(await hasDb()).toBe(false);

  for (const path of ["/cat", "/cat/about", "/no-such-page"]) {
    await page.goto(path);
    await expect(page.locator("main")).toBeVisible();
    expect(await opens(), path).toBe(0);
  }
  expect(await hasDb()).toBe(false);
  expect(await storedFlag(page)).toBe("0");
});

test("有这个标志之前就存过图的老访客：没有标志也读得到，并补上标志", async ({ page }) => {
  await saveOwnPet(page, "cutout", undefined, { flag: false });
  expect(await storedFlag(page)).toBeNull();
  await page.goto("/");
  await expect(scene(page)).toHaveAttribute("data-own", "cutout");
  await expect.poll(() => storedFlag(page)).toBe("1");
});

test("老访客本地已有一个空库、没有标志：读一次记下 '0'，之后不再打开", async ({ page }) => {
  await page.goto("/cat/about");
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        // 早先版本每位访客都会被建一个空库
        const open = indexedDB.open("pet-cutout", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("cutouts");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          open.result.close();
          resolve();
        };
      }),
  );
  expect(await storedFlag(page)).toBeNull();
  await page.goto("/");
  await expect(scene(page).locator("img")).toHaveAttribute("src", /^\/pets\//);
  await expect.poll(() => storedFlag(page)).toBe("0");
});

test("抠好的图：首页、圆窗、起盘页、404 都换上；点「换回默认的猫」就删掉，刷新后也不再出现", async ({ page }) => {
  await saveOwnPet(page, "cutout");
  await page.goto("/");
  await expect(scene(page)).toHaveAttribute("data-own", "cutout");
  await expect(scene(page).locator("img")).toHaveAttribute("src", /^blob:/);
  await expect(windowPet(page)).toHaveAttribute("data-own", "cutout");
  await page.goto("/cat");
  await expect(page.locator(".pet--perch")).toHaveAttribute("data-own", "cutout");
  await page.goto("/no-such-page");
  await expect(headPet(page)).toHaveAttribute("data-own", "cutout");

  await page.goto("/");
  await page.getByRole("button", { name: "换回默认的猫" }).click();
  await expect(page.getByTestId("pet-note").getByRole("status")).toContainText("已换回默认的猫");
  await expect.poll(() => storedFlag(page), "删到一张不剩：标志记成没有").toBe("0");
  await expect(page.getByTestId("pet-note").getByRole("status")).toBeFocused();
  await expect(scene(page).locator("img")).toHaveAttribute("src", /^\/pets\//);
  await page.reload();
  await expect(scene(page).locator("img")).toHaveAttribute("src", /^\/pets\//);
  await expect(page.getByTestId("pet-note")).toHaveCount(0);
});

test("没抠成的方形照片：只放进圆窗，画里还是默认的那只", async ({ page }) => {
  await saveOwnPet(page, "photo");
  await page.goto("/");
  await expect(windowPet(page)).toHaveAttribute("data-own", "photo");
  await expect(scene(page).locator("img")).toHaveAttribute("src", /^\/pets\//);
  await expect(page.getByTestId("pet-note")).toContainText("没能把猫完整抠出来");
});

test("结果页：同一只猫的盘才换；分享卡的窗口里是自家的图，合成不发上传请求", async ({ page }) => {
  await mockApi(page, exact, { record: exact.record });
  await saveOwnPet(page, "cutout", NAME);
  const sent: string[] = [];
  page.on("request", (r) => r.method() !== "GET" && sent.push(`${r.method()} ${r.url()}`));
  await page.goto(`/cat/r/${exact.id}`);
  await expect(headPet(page)).toHaveAttribute("data-own", "cutout");
  // 分享卡靠近视口才加载与合成：先滚到面板
  await page.getByTestId("share-card-panel").scrollIntoViewIfNeeded();
  const card = page.getByTestId("share-card-image");
  await expect(card).toHaveAttribute("data-composed", "true");
  const rgb = await card.evaluate((img: HTMLImageElement) => {
    const c = document.createElement("canvas");
    c.width = 1080;
    c.height = 1440;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    return [...ctx.getImageData(540, 600, 1, 1).data];
  });
  expect(rgb.slice(0, 3), "窗口正中是自家的图").toEqual([0, 255, 0]);
  expect(sent).toEqual([]);

  // 名字对不上：是另一只，题头按毛色用默认的，分享卡也不换
  await page.evaluate(() => localStorage.setItem("maoxiang.own-pet.v1", JSON.stringify({ cat: "另一只" })));
  await page.reload();
  await expect(headPet(page).locator("img")).toHaveAttribute("src", /^\/pets\//);
  await page.getByTestId("share-card-panel").scrollIntoViewIfNeeded();
  await expect(page.getByTestId("share-card-image")).toHaveAttribute("data-composed", "false");
  await expect(page.getByTestId("pet-note")).toHaveCount(0);
});

test("点开别人分享的结果：不会放进访客自己的猫", async ({ page }) => {
  await mockApi(page, exact, { record: exact.record, visitor: true });
  await saveOwnPet(page, "cutout", NAME);
  await page.goto(`/cat/r/${exact.id}`);
  await expect(page.getByTestId("visitor-banner")).toBeVisible();
  await expect(headPet(page).locator("img")).toHaveAttribute("src", /^\/pets\//);
  await expect(page.getByTestId("pet-note")).toHaveCount(0);
});

test("选了照片就开始换；移除照片时一起撤掉", async ({ page }) => {
  await page.goto("/cat");
  const note = page.getByTestId("pet-note");
  await page.getByTestId("photo-input").setInputFiles(await makeJpeg(page, { width: 400, height: 300 }));
  await expect(note.getByRole("button", { name: "换回默认的猫" })).toBeVisible({ timeout: 45_000 });
  expect(await storedFlag(page), "存下来了，标志记成有").toBe("1");
  await page.getByRole("button", { name: "移除" }).click();
  await expect(note).toHaveCount(0);
  await expect.poll(() => storedFlag(page), "撤掉后一张不剩，标志记成没有").toBe("0");
  await expect(page.locator(".pet--perch").locator("img")).toHaveAttribute("src", /^\/pets\//);
});

test("照片被判定不是猫：画里换回默认的", async ({ page }) => {
  await mockApi(page, exact, { record: draft });
  await page.route("**/api/cat/readings/*/photo", (r) => r.fulfill({ json: { ...featuresRejectedFixture, quality: { ...featuresRejectedFixture.quality!, isTarget: false, reasons: ["not_target"] } } }));
  await saveOwnPet(page, "cutout", NAME);
  await page.goto(`/cat/r/${exact.id}`);
  await expect(headPet(page)).toHaveAttribute("data-own", "cutout");
  await page.locator("#features").getByTestId("photo-input").setInputFiles(await makeJpeg(page, { width: 300, height: 200 }));
  await expect(page.locator("#features")).toContainText("看不出是猫");
  await expect(headPet(page).locator("img")).toHaveAttribute("src", /^\/pets\//);
  await expect(page.getByTestId("pet-note")).toHaveCount(0);
});
