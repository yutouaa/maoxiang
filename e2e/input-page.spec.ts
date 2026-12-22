import { expect, test } from "@playwright/test";
import { jpegMetadataKinds } from "../components/photo/exif";
import { inspectPreview, makeJpeg, previewBytes } from "./support/photos";

// 固定「今天」为东八区的 2026-12-10，校验用例才不随日期漂移
const NOW = new Date("2026-12-10T04:00:00Z");

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
});

test("输入页：标题、三步说明、三种生日模式切换出对应字段", async ({ page }) => {
  await page.goto("/cat");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("为猫咪起盘");
  await expect(page.getByRole("list", { name: "起盘三步" }).getByRole("listitem")).toHaveCount(3);

  // 默认：知道生日，只有「出生日期」
  await expect(page.getByRole("group", { name: "出生日期" })).toBeVisible();
  await expect(page.getByRole("group", { name: "到家日" })).toHaveCount(0);

  await page.getByText("只知年月", { exact: true }).click();
  await expect(page.getByRole("group", { name: "出生年月" })).toBeVisible();
  await expect(page.getByRole("group", { name: "到家日" })).toBeVisible();

  await page.getByText("只知到家日", { exact: true }).click();
  await expect(page.getByRole("group", { name: "出生年月" })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "到家日" })).toBeVisible();

  // 为何没有时柱
  await page.getByText("为何没有时柱？").click();
  await expect(page.getByText("硬定时辰便是妄断")).toBeVisible();
});

test("输入页：空提交给出错误摘要并聚焦；改字段后对应错误消失", async ({ page }) => {
  await page.goto("/cat");
  await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
  const summary = page.locator("main").getByRole("alert").filter({ hasText: "处需要修改" });
  await expect(summary).toBeVisible();
  await expect(summary).toContainText("请给猫咪取个名字。");
  await expect(summary).toContainText("请选完整的出生日期。");
  await expect(summary.locator("xpath=..")).toBeFocused();

  await page.getByLabel("猫名").fill("雪团");
  await expect(page.getByText("请给猫咪取个名字。")).toHaveCount(0);
});

test("输入页：只知年月时缺到家日被拒；到家日晚于今天被拒", async ({ page }) => {
  await page.goto("/cat");
  await page.getByLabel("猫名").fill("雪团");
  await page.getByText("只知年月", { exact: true }).click();
  await page.getByLabel("出生年月：年").selectOption("2024");
  await page.getByLabel("出生年月：月").selectOption("5");
  await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
  await expect(page.locator("main").getByRole("alert").first()).toContainText("请选完整的到家日。");

  await page.getByLabel("到家日：年").selectOption("2026");
  await page.getByLabel("到家日：月").selectOption("12");
  await page.getByLabel("到家日：日").selectOption("11");
  await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
  await expect(page.locator("main").getByRole("alert").first()).toContainText("到家日不能晚于今天。");
});

test("输入页：未来的出生日期被拒", async ({ page }) => {
  await page.goto("/cat");
  await page.getByLabel("猫名").fill("雪团");
  await page.getByLabel("出生日期：年").selectOption("2026");
  await page.getByLabel("出生日期：月").selectOption("12");
  await page.getByLabel("出生日期：日").selectOption("11");
  await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
  await expect(page.locator("main").getByRole("alert").first()).toContainText("出生日期不能晚于今天。");
});

test("输入页：合法提交只发一个请求到本域名，带 schemaVersion，并跳转结果页", async ({ page }) => {
  let body: unknown;
  await page.route("**/api/cat/readings", async (route) => {
    body = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ id: "abc123", deleteToken: "tok", expiresAt: "2027-06-01T00:00:00Z", chart: {} }),
    });
  });
  await page.goto("/cat");
  await page.getByLabel("猫名").fill("雪团");
  await page.getByText("母", { exact: true }).click();
  await page.getByLabel("出生日期：年").selectOption("2024");
  await page.getByLabel("出生日期：月").selectOption("2");
  await page.getByLabel("出生日期：日").selectOption("29");
  await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
  await page.waitForURL("**/cat/r/abc123");
  expect(body).toEqual({
    schemaVersion: 1,
    species: "cat",
    name: "雪团",
    sex: "female",
    birth: { mode: "exact", year: 2024, month: 2, day: 29 },
  });
  // 只记编号与删除凭证，不记生日
  const saved = await page.evaluate(() => localStorage.getItem("maoxiang.readings.v1"));
  expect(saved).toContain("abc123");
  expect(saved).not.toContain("2024");
});

test("输入页：后端报错时显示可读提示并留在页面", async ({ page }) => {
  await page.route("**/api/cat/readings", (route) =>
    route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ error: { code: "rate_limited", message: "今天的次数已用完，明天再来。" } }) }),
  );
  await page.goto("/cat");
  await page.getByLabel("猫名").fill("雪团");
  await page.getByLabel("出生日期：年").selectOption("2024");
  await page.getByLabel("出生日期：月").selectOption("2");
  await page.getByLabel("出生日期：日").selectOption("1");
  await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("今天的次数已用完，明天再来。");
  await expect(page).toHaveURL(/\/cat$/);
});

test("输入页：脚本还没到齐时就填了名字、点了单选，接管后不丢，提交的就是界面上看到的", async ({ page }) => {
  // 慢手机、慢网：页面先画出来，脚本晚到。水合前填的值如果不认领，名字会被清空，单选停在「看着选了、状态里没选」
  await page.route("**/_next/static/**/*.js", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  let sent: { name?: string; sex?: string } | undefined;
  await page.route("**/api/cat/readings", async (route) => {
    sent = route.request().postDataJSON() as typeof sent;
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "internal", message: "到这里就够了" } }) });
  });

  await page.goto("/cat", { waitUntil: "commit" });
  await page.locator("#field-name").fill("雪团");
  await page.getByText("母", { exact: true }).click();
  // 年份选项要等页面接管后才有：选上它就说明脚本已经接管、并重渲染过了
  await page.getByLabel("出生日期：年").selectOption("2024");
  await page.getByLabel("出生日期：月").selectOption("5");
  await page.getByLabel("出生日期：日").selectOption("20");

  await expect(page.locator("#field-name")).toHaveValue("雪团");
  await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
  await expect.poll(() => sent).toMatchObject({ name: "雪团", sex: "female" });
});

test.describe("照片前处理", () => {
  test("带 GPS 的大图：长边 ≤ 1280，预览能在 CSP 下显示", async ({ page }) => {
    await page.goto("/cat");
    const photo = await makeJpeg(page, { width: 4000, height: 3000, orientation: 1, gps: true });
    expect(jpegMetadataKinds(new Uint8Array(photo.buffer))).toContain("exif"); // 样图确实带 EXIF
    await page.getByTestId("photo-input").setInputFiles(photo);
    await expect(page.getByTestId("photo-size")).toBeVisible();
    const out = await inspectPreview(page);
    expect(Math.max(out.width, out.height)).toBeLessThanOrEqual(1280);
    expect([out.width, out.height]).toEqual([1280, 960]);
  });

  for (const [orientation, top, bottom] of [
    [6, "red", "blue"],
    [8, "blue", "red"],
  ] as const) {
    test(`方向 ${orientation} 的样图转正（上${top === "red" ? "红" : "蓝"}下${bottom === "red" ? "红" : "蓝"}），竖图`, async ({ page }) => {
      await page.goto("/cat");
      const photo = await makeJpeg(page, { width: 600, height: 300, orientation });
      await page.getByTestId("photo-input").setInputFiles(photo);
      await expect(page.getByTestId("photo-size")).toBeVisible();
      const out = await inspectPreview(page);
      expect([out.width, out.height]).toEqual([300, 600]);
      expect(out.top).toBe(top);
      expect(out.bottom).toBe(bottom);
    });
  }

  test("无 EXIF 的横图保持方向，且不放大小图", async ({ page }) => {
    await page.goto("/cat");
    await page.getByTestId("photo-input").setInputFiles(await makeJpeg(page, { width: 600, height: 300 }));
    await expect(page.getByTestId("photo-size")).toBeVisible();
    const out = await inspectPreview(page);
    expect([out.width, out.height]).toEqual([600, 300]);
    expect(out.left).toBe("red");
    expect(out.right).toBe("blue");
  });

  test("HEIC 之类解不出来的格式给出可读提示，不卡住表单", async ({ page }) => {
    await page.goto("/cat");
    await page.getByTestId("photo-input").setInputFiles({ name: "IMG_0001.HEIC", mimeType: "image/heic", buffer: Buffer.from("not really heic") });
    await expect(page.locator("main").getByRole("alert")).toContainText("HEIC");
    await expect(page.getByTestId("photo-size")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "起盘 · 立三柱" })).toBeEnabled();
  });

  test("损坏的 JPEG 与非图片文件分别给出提示", async ({ page }) => {
    await page.goto("/cat");
    await page.getByTestId("photo-input").setInputFiles({ name: "bad.jpg", mimeType: "image/jpeg", buffer: Buffer.from("garbage") });
    await expect(page.locator("main").getByRole("alert")).toContainText("已损坏或无法读取");
    await page.getByTestId("photo-input").setInputFiles({ name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("hi") });
    await expect(page.locator("main").getByRole("alert")).toContainText("请选择图片文件");
  });

  test("可以移除照片，预览消失", async ({ page }) => {
    await page.goto("/cat");
    await page.getByTestId("photo-input").setInputFiles(await makeJpeg(page, { width: 300, height: 200 }));
    await expect(page.getByTestId("photo-size")).toBeVisible();
    await page.getByRole("button", { name: "移除" }).click();
    await expect(page.getByTestId("photo-size")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "选择照片" })).toBeVisible();
  });
});

// 要读字节就得 fetch(blob:)，站点 CSP 不允许，所以这组用例关掉 CSP 只为读取；
// 处理逻辑与上面的用例走同一条路径。
test.describe("照片前处理：输出字节", () => {
  test.use({ bypassCSP: true });

  test("带 GPS 的大图：体积 ≤ 500 KB，EXIF、XMP、GPS 全部不在输出里", async ({ page }) => {
    await page.goto("/cat");
    const photo = await makeJpeg(page, { width: 4000, height: 3000, orientation: 6, gps: true });
    await page.getByTestId("photo-input").setInputFiles(photo);
    await expect(page.getByTestId("photo-size")).toBeVisible();
    const out = await previewBytes(page);
    expect(out.type).toBe("image/jpeg");
    expect(out.size).toBeLessThanOrEqual(500 * 1024);
    expect(jpegMetadataKinds(new Uint8Array(out.bytes))).toEqual([]);
    const text = Buffer.from(out.bytes).toString("latin1");
    expect(text).not.toContain("Exif");
    expect(text).not.toContain("GPS");
    expect(text).not.toContain("http://ns.adobe.com");
  });
});

test("输入页与品牌页请求外域为 0", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const external: string[] = [];
  page.on("request", (req) => {
    const url = req.url();
    if (url.startsWith("data:") || url.startsWith("blob:")) return;
    if (new URL(url).origin !== origin) external.push(url);
  });
  for (const path of ["/", "/cat"]) {
    const res = await page.goto(path, { waitUntil: "networkidle" });
    expect(res?.status()).toBe(200);
  }
  expect(external).toEqual([]);
});

test("不存在的物种 404", async ({ page }) => {
  const res = await page.goto("/nope");
  expect(res?.status()).toBe(404);
});

test("页面不禁止缩放", async ({ page }) => {
  await page.goto("/cat");
  const content = await page.locator('meta[name="viewport"]').getAttribute("content");
  expect(content).not.toMatch(/maximum-scale|user-scalable\s*=\s*(no|0)/);
});
