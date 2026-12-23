import { existsSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { catFixtures, featuresRejectedFixture } from "./support/fixtures";
import { readFixtureEventsText } from "@/fixtures/node";
import type { ReadingRecord } from "@/lib/contracts";
import { mockApi } from "./support/mock-api";
import { makeJpeg } from "./support/photos";

const exact = catFixtures.exact;
const draftRecord = (patch: Partial<ReadingRecord> = {}): ReadingRecord => ({ ...exact.record, status: "draft", features: null, lore: null, reading: null, ...patch });
const main = (page: import("@playwright/test").Page) => page.locator("main");
// 词表由 T5 的 species/cat/features.json 提供；它合并之前，芯片只展示、不可改，修改流程的用例随之等待
const hasVocab = existsSync(path.join(process.cwd(), "species", "cat", "features.json"));

test.describe("结果页：盘面就绪", () => {
  test("先显示盘面与流年流月，还没有识别结果时说明可上传或手选，解读按钮可用", async ({ page }) => {
    await mockApi(page, exact, { record: draftRecord() });
    await page.goto(`/cat/r/${exact.id}`);
    await expect(main(page).getByRole("heading", { level: 1 })).toHaveText("雪团的命盘");
    // 盘面：三柱干支都在
    const chart = page.locator("#chart");
    for (const k of ["year", "month", "day"] as const) await expect(chart).toContainText(exact.chart.pillars[k].nayin);
    await expect(chart).toContainText("无"); // 时柱
    await expect(page.locator("#flow")).toContainText(exact.chart.flow.year.ganzhi);
    await expect(page.locator("#flow")).toContainText(exact.chart.flow.month.ganzhi);
    await expect(page.locator("#features")).toContainText("没有照片");
    await expect(page.getByRole("button", { name: "生成解读" })).toBeEnabled();
  });

  test("宽屏分两栏、窄屏一列：盘面在左、解读在右；页头、正文、页脚左缘对齐", async ({ page }) => {
    await mockApi(page, exact, { record: draftRecord() });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/cat/r/${exact.id}`);
    await page.locator("#chart").waitFor();
    const box = async (sel: string) => (await page.locator(sel).boundingBox())!;
    const [chart, flow, reading] = [await box("#chart"), await box("#flow"), await box("#reading")];
    expect(reading.x, "解读在盘面右边").toBeGreaterThan(chart.x + chart.width);
    expect(flow.x, "流年流月与盘面同一栏").toBeCloseTo(chart.x, 0);
    const header = await page.locator(".site-header > div a").first().boundingBox();
    const footer = await page.locator("body > footer").boundingBox();
    expect(header!.x, "页头与盘面左缘对齐").toBeCloseTo(chart.x, 0);
    expect(footer!.x, "页脚与盘面左缘对齐").toBeLessThanOrEqual(chart.x);

    await page.setViewportSize({ width: 390, height: 800 });
    await expect.poll(async () => (await box("#reading")).x).toBeLessThan(40);
    const [chart2, reading2] = [await box("#chart"), await box("#reading")];
    expect(reading2.y, "窄屏解读在盘面下面").toBeGreaterThan(chart2.y + chart2.height);
  });

  test("宽屏左栏吸顶：读解读时盘面不离开视野；装不下就栏内滚动，并且能用键盘滚；窄屏不吸顶", async ({ page }) => {
    await mockApi(page, exact, { record: exact.record }); // 已有解读，右栏足够长
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/cat/r/${exact.id}`);
    await page.locator("#reading [data-basis]").first().waitFor();
    const aside = page.locator(".result-aside");
    const top = async () => Math.round((await aside.boundingBox())!.y);

    await page.evaluate(() => window.scrollTo(0, 400));
    await expect.poll(top, "滚动后左栏停在页头下面").toBe(88);
    const { sh, ch } = await aside.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }));
    expect(sh, "左栏比视口高，所以封顶").toBeGreaterThan(ch);
    expect(ch, "封顶高度在视口以内").toBeLessThanOrEqual(800 - 88);
    // 栏内滚动必须能用键盘：有 tabindex，并且用两张卡的标题命名
    await expect(aside).toHaveAttribute("tabindex", "0");
    await expect(page.getByRole("region", { name: /盘面.*流年流月/ })).toBeVisible();
    await aside.focus();
    await page.keyboard.press("PageDown");
    await expect.poll(() => aside.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

    // 视口高到装得下：不出滚动条，也不多一个没用的 Tab 停靠点
    await page.setViewportSize({ width: 1280, height: 1500 });
    await expect(aside).not.toHaveAttribute("tabindex", /.*/);
    await expect.poll(() => aside.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);

    // 窄屏单列：不吸顶，不封顶
    await page.setViewportSize({ width: 390, height: 800 });
    await expect.poll(() => aside.evaluate((el) => getComputedStyle(el).position)).toBe("static");
    await expect(aside).not.toHaveAttribute("tabindex", /.*/);
    expect(await aside.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  });

  test("取回命盘后，常驻的播报区才写进「命盘已取回。」：区域先于文字存在，前后是同一个元素", async ({ page }) => {
    await mockApi(page, exact, { record: draftRecord() });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    // 后注册的先生效：只把取记录的 GET 拖住，其余请求原样放行
    await page.route(`**/api/cat/readings/${exact.id}`, async (route) => {
      if (route.request().method() === "GET") await gate;
      await route.fallback();
    });
    await page.goto(`/cat/r/${exact.id}`, { waitUntil: "domcontentloaded" });
    const status = main(page).locator("p.sr-only[role=status]").first();
    await expect(status).toBeAttached();
    await expect(status).toHaveText("");
    await status.evaluate((el) => ((window as unknown as { __ready: Element }).__ready = el));
    release();
    await expect(status).toHaveText("命盘已取回。");
    expect(await status.evaluate((el) => el === (window as unknown as { __ready: Element }).__ready)).toBe(true);
  });

  test("记录不存在（已删除或过期）：给出说明与重新起盘入口", async ({ page }) => {
    await mockApi(page, exact, { record: "missing" });
    await page.goto(`/cat/r/${exact.id}`);
    await expect(main(page).getByRole("heading", { level: 1 })).toHaveText("找不到这份结果");
    await expect(main(page).getByRole("link", { name: "重新起盘" })).toHaveAttribute("href", "/cat");
  });

  test("取记录失败（服务不可用）：显示错误与重试", async ({ page }) => {
    await page.route("**/api/cat/readings/**", (r) => r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "internal", message: "服务暂时出了点问题。" } }) }));
    await page.goto(`/cat/r/${exact.id}`);
    await expect(main(page).getByRole("alert")).toContainText("服务暂时出了点问题。");
    await expect(main(page).getByRole("button", { name: "重试" })).toBeVisible();
  });

  test("请求外域为 0", async ({ page, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    const external: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (url.startsWith("data:") || url.startsWith("blob:")) return;
      if (new URL(url).origin !== origin) external.push(url);
    });
    await mockApi(page, exact);
    await page.goto(`/cat/r/${exact.id}`, { waitUntil: "networkidle" });
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
    expect(external).toEqual([]);
  });
});

test.describe("结果页：识别可改", () => {
  test("记录里已有识别结果：显示芯片与命中条文数", async ({ page }) => {
    await mockApi(page, exact, { record: draftRecord({ features: exact.features, lore: exact.lore }) });
    await page.goto(`/cat/r/${exact.id}`);
    const panel = page.locator("#features");
    await expect(panel.getByTestId("feature-status")).toHaveText("已识别，点一下可修改。");
    for (const f of exact.features.features) await expect(panel).toContainText(`${f.feature}：${f.value}`);
    await expect(panel.getByTestId("lore-count")).toHaveText("已命中 3 条古籍条文。");
  });

  test("相处小建议不用等解读就有：日主画像、五个场景、本月、时令，并写明不是古籍原文", async ({ page }) => {
    await mockApi(page, exact);
    await page.goto(`/cat/r/${exact.id}`);
    const care = page.getByRole("region", { name: "相处小建议" });
    await expect(care).toContainText(`日主${exact.record.chart.dayMaster.stem}${exact.record.chart.dayMaster.element}`);
    for (const label of ["玩耍", "吃喝", "住处", "亲近", "日常", `本月${exact.record.chart.flow.month.tenGod}`]) await expect(care.getByText(label, { exact: true })).toBeVisible();
    await expect(care).toContainText("不是古籍原文");
  });

  test("照片被拒：写明原因，不挡手选与解读", async ({ page }) => {
    await mockApi(page, exact, { record: draftRecord({ features: featuresRejectedFixture }) });
    await page.goto(`/cat/r/${exact.id}`);
    const panel = page.locator("#features");
    await expect(panel.getByTestId("feature-status")).toContainText("这张照片不合适");
    await expect(panel).toContainText("照片里不止一只");
    await expect(panel).toContainText("照片不够清晰");
    await expect(panel.getByRole("button", { name: "选择照片" })).toBeVisible();
    await expect(page.getByRole("button", { name: "生成解读" })).toBeEnabled();
  });

  test("从输入页带照片起盘：结果页自动上传识别（multipart、字段 photo），随后显示芯片", async ({ page }) => {
    const seen = await mockApi(page, exact, { record: draftRecord() });
    await page.clock.setFixedTime(new Date("2026-12-10T04:00:00Z"));
    await page.goto("/cat");
    await page.getByLabel("猫名").fill("雪团");
    await page.getByLabel("出生日期：年").selectOption("2021");
    await page.getByLabel("出生日期：月").selectOption("6");
    await page.getByLabel("出生日期：日").selectOption("15");
    await page.getByTestId("photo-input").setInputFiles(await makeJpeg(page, { width: 800, height: 600, gps: true }));
    await expect(page.getByTestId("photo-size")).toBeVisible();
    await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
    await page.waitForURL(`**/cat/r/${exact.id}`);
    await expect(page.locator("#features")).toContainText("毛色：纯白");
    const upload = seen.find((s) => s.path.endsWith("/photo"));
    expect(upload?.method).toBe("POST");
    expect(upload?.contentType).toContain("multipart/form-data");
    expect(upload?.body ?? "").toContain('name="photo"');
    // 上传的是前端处理后的副本：不含 EXIF 与 GPS 字样
    expect(upload?.body ?? "").not.toContain("Exif");
    expect(upload?.body ?? "").not.toContain("GPS");
  });

  test("识别还在上传时站内跳走：浏览器里这次上传被取消（不为没人看的结果继续占模型）", async ({ page }) => {
    await mockApi(page, exact, { record: draftRecord() });
    // 上传永远不返回：只有页面主动取消，请求才会结束
    await page.route("**/api/cat/readings/*/photo", () => new Promise<void>(() => {}));
    await page.clock.setFixedTime(new Date("2026-12-10T04:00:00Z"));
    await page.goto("/cat");
    await page.getByLabel("猫名").fill("雪团");
    await page.getByLabel("出生日期：年").selectOption("2021");
    await page.getByLabel("出生日期：月").selectOption("6");
    await page.getByLabel("出生日期：日").selectOption("15");
    await page.getByTestId("photo-input").setInputFiles(await makeJpeg(page, { width: 800, height: 600 }));
    await expect(page.getByTestId("photo-size")).toBeVisible();
    await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
    const sent = page.waitForRequest((r) => r.url().endsWith("/photo") && r.method() === "POST");
    await page.waitForURL(`**/cat/r/${exact.id}`);
    const upload = await sent;
    await expect(page.locator("#features")).toContainText("正在识别");
    const cancelled = page.waitForEvent("requestfailed", (r) => r === upload);
    await page.locator(".site-header > div a").first().click(); // 站内跳转：页面没有整体刷新，只有 AbortSignal 能让请求结束
    await cancelled;
  });

  test("识别上传失败：给出原因，仍可手选与解读，可重新上传", async ({ page }) => {
    await page.route("**/api/cat/readings/*/photo", (r) => r.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: { code: "photo_unreadable", message: "这张照片读不出来，请换一张。" } }) }));
    await mockApi(page, exact, { record: draftRecord() });
    await page.route("**/api/cat/readings/*/photo", (r) => r.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: { code: "photo_unreadable", message: "这张照片读不出来，请换一张。" } }) }));
    await page.goto(`/cat/r/${exact.id}`);
    await page.locator("#features").getByTestId("photo-input").setInputFiles(await makeJpeg(page, { width: 300, height: 200 }));
    await expect(page.locator("#features").getByRole("alert")).toContainText("这张照片读不出来，请换一张。");
    await expect(page.getByRole("button", { name: "生成解读" })).toBeEnabled();
  });

  test.describe("改特征（需要 T5 的特征词表）", () => {
    test.skip(!hasVocab, "species/cat/features.json 还没有合并进来（T5），芯片暂不可改");

    test("点芯片改毛色：出现选项，保存后按全量清单 PUT，芯片更新为「已手选」", async ({ page }) => {
      const seen = await mockApi(page, exact, { record: draftRecord({ features: exact.features, lore: exact.lore }) });
      await page.goto(`/cat/r/${exact.id}`);
      await page.getByRole("button", { name: /^毛色\s*：\s*纯白.*修改$/ }).click();
      const editor = page.getByRole("group", { name: /修改「毛色」/ });
      await expect(editor.locator("legend")).toBeFocused();
      await page.getByRole("radio", { name: /^纯黑/ }).check();
      await page.getByRole("button", { name: "保存" }).click();
      await expect(page.locator("#features")).toContainText("毛色：纯黑");
      await expect(page.locator("#features")).toContainText("已手选");
      const put = seen.find((s) => s.method === "PUT");
      expect(JSON.parse(put!.body!)).toEqual({
        features: [
          { feature: "尾色", value: "黑" },
          { feature: "眼色", value: "金" },
          { feature: "毛色", value: "纯黑" },
        ],
      });
    });

    test("保存被拒（特征不在词表）：就地显示后端给的原因，不丢选择", async ({ page }) => {
      await mockApi(page, exact, { record: draftRecord({ features: exact.features }) });
      await page.route("**/api/cat/readings/*/features", (r) => r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: { code: "invalid_features", message: "有特征不在词表里。" } }) }));
      await page.goto(`/cat/r/${exact.id}`);
      await page.getByRole("button", { name: /^眼色\s*：\s*金.*修改$/ }).click();
      await page.getByRole("radio", { name: /^银/ }).check();
      await page.getByRole("button", { name: "保存" }).click();
      await expect(page.locator("#features").getByRole("alert")).toContainText("有特征不在词表里。");
      await expect(page.getByRole("radio", { name: /^银/ })).toBeChecked();
    });
  });
});

test.describe("结果页：解读", () => {
  test("生成解读：先看到「推演中」，完成后每块都有依据标签，引文可展开且逐字", async ({ page }) => {
    await mockApi(page, exact, { record: draftRecord({ features: exact.features, lore: exact.lore }), readingDelayMs: 600 });
    await page.goto(`/cat/r/${exact.id}`);
    await page.getByRole("button", { name: "生成解读" }).click();
    await expect(page.locator("#reading").getByText("推演中…")).toBeVisible();
    await expect(page.getByRole("button", { name: "生成解读" })).toHaveCount(0);

    const reading = page.locator("#reading");
    await expect(reading.getByTestId("generated-by")).toHaveText("AI 措辞，条文由代码引入");
    const blocks = exact.reading.sections.flatMap((s) => s.blocks);
    await expect(reading.locator("[data-basis]")).toHaveCount(blocks.length);
    await expect(reading.locator('[data-basis="classic"]')).toHaveCount(blocks.filter((b) => b.basis === "classic").length);
    await expect(reading.locator('[data-basis="derived"]')).toHaveCount(blocks.filter((b) => b.basis === "derived").length);

    // 引文：展开前原文不可见，展开后显示书名、来源层级、逐字原文
    const first = exact.reading.citations[0];
    const details = reading.locator("details").first();
    await expect(details.getByTestId("citation-quote")).toBeHidden();
    await details.locator("summary").click();
    await expect(details.getByTestId("citation-quote")).toHaveText(first.quote);
    await expect(details).toContainText(first.book);
    await expect(details).toContainText(first.layer);
  });

  test("解读没讲到的命中条文：面相一节下折叠列出原文与强弱，已引用的不重复", async ({ page }) => {
    const extra = { ...exact.lore.hits[0], entryId: "extra-hit", strength: "partial" as const, quote: "另一条没有讲到的原文" };
    await mockApi(page, exact, { record: { ...exact.record, lore: { ...exact.lore, hits: [...exact.lore.hits, extra] } } });
    await page.goto(`/cat/r/${exact.id}`);
    const more = page.getByTestId("more-hits");
    await expect(more.getByText(extra.quote)).toBeHidden();
    await more.getByText("另有 1 条相关条文").click();
    await expect(more.getByText(extra.quote)).toBeVisible();
    await expect(more.getByText(/^部分相合/)).toBeVisible();
    await expect(more.locator("li")).toHaveCount(1);
  });

  test("降级：提示原因，并标明「由规则条文生成」", async ({ page }) => {
    await mockApi(page, exact, {
      record: draftRecord({ features: exact.features }),
      readingBody: readFixtureEventsText(exact, "degraded"),
    });
    await page.goto(`/cat/r/${exact.id}`);
    await page.getByRole("button", { name: "生成解读" }).click();
    const reading = page.locator("#reading");
    await expect(reading.getByTestId("generated-by")).toHaveText("由规则条文生成");
    const reason = exact.readingDegraded.degradedReason!;
    const text = { model_error: "AI 模型暂时不可用", timeout: "AI 模型响应超时", critic: "没有通过校对", budget: "今日解读额度已用完" }[reason];
    await expect(reading.getByRole("status").filter({ hasText: text })).toBeVisible();
    // 降级流里先到的文字被丢弃：页面上没有「半截」的 AI 文本
    await expect(reading.locator("[data-basis]").first()).toBeVisible();
  });

  test("已完成的记录：刷新后直接是最终版，没有「生成解读」按钮", async ({ page }) => {
    await mockApi(page, exact, { record: exact.record });
    await page.goto(`/cat/r/${exact.id}`);
    await expect(page.locator("#reading [data-basis]").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "生成解读" })).toHaveCount(0);
  });

  test("流中的 error 事件：显示可读错误，可重试", async ({ page }) => {
    const body = JSON.stringify({ type: "error", data: { code: "conflict", message: "这份解读正在生成，请稍候。" } }) + "\n";
    await mockApi(page, exact, { record: draftRecord(), readingBody: body });
    await page.goto(`/cat/r/${exact.id}`);
    await page.getByRole("button", { name: "生成解读" }).click();
    await expect(page.locator("#reading").getByRole("alert")).toContainText("这份解读正在生成，请稍候。");
    await expect(page.locator("#reading").getByRole("button", { name: "重试" })).toBeVisible();
  });

  test("流在 done 之前断开：提示中断，可重试", async ({ page }) => {
    const lines = readFixtureEventsText(exact).split("\n").filter(Boolean);
    const cut = lines.slice(0, 4).join("\n") + "\n"; // lore + 几个 delta，没有 reading 和 done
    await mockApi(page, exact, { record: draftRecord(), readingBody: cut });
    await page.goto(`/cat/r/${exact.id}`);
    await page.getByRole("button", { name: "生成解读" }).click();
    await expect(page.locator("#reading").getByRole("alert")).toContainText("解读中断了");
  });

  test("限流（HTTP 429）：显示后端给的中文提示", async ({ page }) => {
    await mockApi(page, exact, {
      record: draftRecord(),
      readingStatus: 429,
      readingBody: JSON.stringify({ error: { code: "rate_limited", message: "今天的次数用完了，明天再来。" } }),
    });
    await page.goto(`/cat/r/${exact.id}`);
    await page.getByRole("button", { name: "生成解读" }).click();
    await expect(page.locator("#reading").getByRole("alert")).toContainText("今天的次数用完了，明天再来。");
  });
});

test.describe("结果页：分享位与分享预览", () => {
  test("解读完成前没有分享位，完成后出现分享面板，卡片取自服务端接口（没有照片时是剪影版）", async ({ page }) => {
    await mockApi(page, exact, { record: draftRecord({ features: exact.features, lore: exact.lore }) });
    const cardRequests: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/cat/card/")) cardRequests.push(new URL(r.url()).pathname);
    });
    await page.goto(`/cat/r/${exact.id}`);
    await expect(page.getByTestId("share-card-panel")).toHaveCount(0);
    await page.getByRole("button", { name: "生成解读" }).click();
    const panel = page.locator("main").getByTestId("share-card-panel");
    await expect(panel).toBeVisible();
    // 分享卡靠近视口才开始加载：先滚到面板
    await panel.scrollIntoViewIfNeeded();
    await expect(panel.getByTestId("share-card-image")).not.toHaveAttribute("data-composed", "true");
    await expect.poll(() => cardRequests).toContain(`/api/cat/card/${exact.id}.png`);
    // 分享位只有一个标题与一个保存入口，不重复
    await expect(page.locator("main").getByRole("heading", { level: 2, name: "分享" })).toHaveCount(1);
  });

  test("分享卡（约 1.5 MB）靠近视口才加载：没滚到分享位时不请求，也没有 <img>；滚近了才请求并给 <img> 设 src", async ({ page }) => {
    // 窄屏单列：分享位在首屏下面很远，在「视口加 600px」之外
    await page.setViewportSize({ width: 390, height: 700 });
    await mockApi(page, exact);
    const cardRequests: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/cat/card/")) cardRequests.push(new URL(r.url()).pathname);
    });
    await page.goto(`/cat/r/${exact.id}`);
    const panel = page.locator("main").getByTestId("share-card-panel");
    await expect(panel).toBeAttached();
    await page.waitForLoadState("networkidle");
    const top = await panel.evaluate((el) => el.getBoundingClientRect().top);
    expect(top, "这条用例的前提：分享位在视口加 600px 之外").toBeGreaterThan(700 + 600);
    expect(cardRequests, "没滚近就不该取卡片").toEqual([]);
    await expect(panel.getByTestId("share-card-image")).toHaveCount(0);
    await expect(panel.getByRole("link", { name: "保存卡片" })).toHaveAttribute("aria-disabled", "true");

    await panel.scrollIntoViewIfNeeded();
    const img = panel.getByTestId("share-card-image");
    await expect(img).toHaveAttribute("src", `/api/cat/card/${exact.id}.png`);
    // 预览的 <img> 与载入模板的 Image() 会各取一次同一张图，浏览器缓存命中与否看时序（mock 不带缓存头），所以按地址去重
    await expect.poll(() => [...new Set(cardRequests)]).toEqual([`/api/cat/card/${exact.id}.png`]);
    await expect(panel.getByRole("link", { name: "保存卡片" })).toHaveAttribute("aria-disabled", "false");
  });

  test("浏览器没有 IntersectionObserver：不等靠近，直接加载分享卡", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, "IntersectionObserver");
    });
    await mockApi(page, exact);
    const cardRequests: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/cat/card/")) cardRequests.push(new URL(r.url()).pathname);
    });
    await page.goto(`/cat/r/${exact.id}`);
    const panel = page.locator("main").getByTestId("share-card-panel");
    await expect(panel).toBeAttached();
    expect(await panel.evaluate((el) => el.getBoundingClientRect().top), "分享位在视口之外，没有滚动").toBeGreaterThan(700);
    await expect(panel.getByTestId("share-card-image")).toHaveAttribute("src", `/api/cat/card/${exact.id}.png`);
    // 预览的 <img> 与载入模板的 Image() 会各取一次同一张图，浏览器缓存命中与否看时序（mock 不带缓存头），所以按地址去重
    await expect.poll(() => [...new Set(cardRequests)]).toEqual([`/api/cat/card/${exact.id}.png`]);
  });

  test("键盘焦点进了分享面板也算靠近：Tab 到「保存卡片」前就已开始加载", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await mockApi(page, exact);
    const cardRequests: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/cat/card/")) cardRequests.push(r.url());
    });
    await page.goto(`/cat/r/${exact.id}`);
    const panel = page.locator("main").getByTestId("share-card-panel");
    await expect(panel).toBeAttached();
    await page.waitForLoadState("networkidle");
    expect(cardRequests).toEqual([]);
    // 不滚动，直接把焦点给面板里的链接（读屏软件的虚拟光标也是这样把焦点送进来的）
    await panel.getByRole("link", { name: "保存卡片" }).evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
    await expect.poll(() => cardRequests.length).toBeGreaterThan(0);
    expect(await panel.evaluate((el) => el.getBoundingClientRect().top), "没有滚动：面板仍在视口加 600px 之外").toBeGreaterThan(700 + 600);
  });

  test("已完成的记录刷新后分享面板仍在", async ({ page }) => {
    await mockApi(page, exact);
    await page.goto(`/cat/r/${exact.id}`);
    await expect(page.locator("main").getByTestId("share-card-panel")).toBeVisible();
  });

  test("页头 meta：OG 图指向剪影卡，不收录，标题与描述不带猫名和输入", async ({ page, baseURL }) => {
    await mockApi(page, exact);
    await page.goto(`/cat/r/${exact.id}`);
    const origin = new URL(baseURL!).origin;
    const og = (prop: string) => page.locator(`meta[property="${prop}"]`).getAttribute("content");
    expect(await og("og:image")).toBe(`${origin}/api/cat/card/${exact.id}.og.png`);
    expect(await og("og:image:width")).toBe("1200");
    expect(await og("og:image:height")).toBe("630");
    expect(await page.locator('meta[name="robots"]').getAttribute("content")).toContain("noindex");
    const head = await page.locator("head").innerHTML();
    expect(head).not.toContain(exact.record.input.name);
    expect(await page.title()).toContain("猫咪的命盘");
  });
});

test.describe("结果页：三种生日模式的盘面", () => {
  for (const s of [catFixtures.yearMonth, catFixtures.adoption]) {
    test(`${s.dir}：来源徽标与说明`, async ({ page }) => {
      await mockApi(page, s, { record: s.record });
      await page.goto(`/cat/r/${s.id}`);
      const chart = page.locator("#chart");
      if (s.dir === "adoption") {
        await expect(chart.getByText("到家日盘", { exact: true })).toBeVisible();
        // 交节日的说明来自各柱的 note 与引擎的 warnings，面板自己不另写一行
        await expect(chart).toContainText(`当天${s.chart.boundary.term}交节`);
        await expect(chart).toContainText("是交节日");
      } else {
        await expect(chart.getByText("代用", { exact: true })).toBeVisible();
        await expect(chart).toContainText("日柱用到家日代用");
        await expect(chart).toContainText("出生在此之前的话，月柱会不同");
      }
    });
  }
});

test.describe("结果页：删除", () => {
  test("删除：先确认，带凭证 DELETE，成功后回首页并忘掉本机记录", async ({ page }) => {
    const seen = await mockApi(page, exact, { record: exact.record });
    await page.addInitScript(
      ([id]) => localStorage.setItem("maoxiang.readings.v1", JSON.stringify([{ id, species: "cat", name: "雪团", deleteToken: "tok-1234567890abcdef", createdAt: "2026-12-10T00:00:00Z" }])),
      [exact.id],
    );
    await page.goto(`/cat/r/${exact.id}`);
    await page.getByRole("button", { name: "删除这份结果" }).click();
    await expect(page.getByRole("alertdialog")).toContainText("删除后无法找回");
    await page.getByRole("button", { name: "确定删除" }).click();
    await page.waitForURL((u) => u.pathname === "/");
    const del = seen.find((s) => s.method === "DELETE");
    expect(del?.headers["x-delete-token"]).toBe("tok-1234567890abcdef");
    expect(await page.evaluate(() => localStorage.getItem("maoxiang.readings.v1"))).not.toContain("tok-1234567890abcdef");
  });

  test("页面打开后本机凭证被清掉：说明只能在起盘的设备上删，不发请求", async ({ page }) => {
    const seen = await mockApi(page, exact, { record: exact.record });
    await page.goto(`/cat/r/${exact.id}`);
    await page.getByRole("button", { name: "删除这份结果" }).click();
    await page.evaluate(() => localStorage.removeItem("maoxiang.readings.v1"));
    await page.getByRole("button", { name: "确定删除" }).click();
    await expect(main(page).getByRole("alert")).toContainText("删除凭证不在本机");
    expect(seen.some((s) => s.method === "DELETE")).toBe(false);
  });
});

test.describe("结果页：点开分享链接的访客", () => {
  test("看得到解读与「测测你家的猫」，没有删除、没有改面相", async ({ page }) => {
    const seen = await mockApi(page, exact, { record: exact.record, visitor: true });
    await page.goto(`/cat/r/${exact.id}`);
    const banner = page.getByTestId("visitor-banner");
    await expect(banner.getByRole("link", { name: "测测你家的猫" })).toBeVisible();
    await expect(page.locator("#reading [data-basis]").first()).toBeVisible();
    await expect(page.locator("#features").getByRole("button")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "删除这份结果" })).toHaveCount(0);
    expect(seen.every((s) => s.method === "GET")).toBe(true);
    await banner.getByRole("link", { name: "测测你家的猫" }).click();
    await page.waitForURL((u) => u.pathname === "/cat");
  });

  test("换了设备但登录着、结果在自己名下：按主人显示，删除走账号接口", async ({ page }) => {
    await mockApi(page, exact, { record: exact.record, visitor: true });
    const user = { id: "u1", phoneMasked: "138****8000", createdAt: "2026-12-10T00:00:00Z" };
    await page.route("**/api/auth/session", (r) => r.fulfill({ json: { enabled: true, methods: ["phone"], user, credits: null } }));
    await page.route("**/api/account/readings", (r) => r.fulfill({ json: { items: [{ id: exact.id, species: "cat", status: "ready", name: "雪团", createdAt: user.createdAt, expiresAt: "2027-06-01T00:00:00Z" }] } }));
    const deleted: string[] = [];
    await page.route("**/api/account/readings/**", (r) => {
      deleted.push(r.request().method());
      return r.fulfill({ status: 204 });
    });
    await page.goto(`/cat/r/${exact.id}`);
    await page.getByRole("button", { name: "删除这份结果" }).click();
    await expect(page.getByTestId("visitor-banner")).toHaveCount(0);
    await page.getByRole("button", { name: "确定删除" }).click();
    await page.waitForURL((u) => u.pathname === "/");
    expect(deleted).toEqual(["DELETE"]);
  });

  test("主人还没生成解读：访客看到说明，没有生成按钮（手机也没有吸底条）", async ({ page }) => {
    await mockApi(page, exact, { record: draftRecord(), visitor: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/cat/r/${exact.id}`);
    await expect(page.locator("#reading")).toContainText("主人还没有生成解读");
    await expect(page.getByRole("button", { name: "生成解读" })).toHaveCount(0);
    await expect(page.getByTestId("generate-bar")).toHaveCount(0);
  });
});
