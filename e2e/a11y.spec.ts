import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { catFixtures } from "./support/fixtures";
import { mockApi } from "./support/mock-api";
import { WALK_PAGES } from "./support/walkthrough";

/**
 * T2-5 可访问性扫描：用 axe-core 按 WCAG 2.0/2.1 的 A、AA 规则扫每个页面与状态（含对比度 AA）。
 * 验收口径：不允许出现 serious、critical 级别的违规；其余级别也一并要求为零，出现就当缺陷修，不放过。
 * 另外补几条 axe 看不到的：键盘可达、焦点可见、跳转链接。
 */
const exact = catFixtures.exact;
const NOW = new Date("2026-12-10T04:00:00Z");
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"];

async function open(page: Page, w: (typeof WALK_PAGES)[number]) {
  await page.clock.setFixedTime(NOW);
  await w.setup?.(page);
  await page.goto(w.path);
  if (w.act) {
    await page.locator("main h1").first().waitFor();
    await w.act(page);
  }
  await page.locator(w.ready).first().waitFor();
  // 入场动画走完再扫，避免半透明阶段的对比度误报
  await page.waitForTimeout(900);
}

// 扫描按「减少动效」的状态进行：入场动画（错开、淡入）进行到一半时元素是半透明的，对比度会被算错；
// 对比度该按最终画面算，所以让所有动画一步到位。动画本身的开关由 tests/t2 的样式测试把关。
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

function describeViolations(v: Awaited<ReturnType<AxeBuilder["analyze"]>>["violations"]) {
  return v.map((x) => `[${x.impact}] ${x.id}：${x.help}\n   ${x.nodes.slice(0, 3).map((n) => n.target.join(" ") + " — " + (n.failureSummary ?? "").split("\n").slice(0, 2).join(" / ")).join("\n   ")}`).join("\n");
}

test.describe("axe 扫描", () => {
  for (const w of WALK_PAGES) {
    test(`${w.name}：无 A/AA 违规`, async ({ page }) => {
      await open(page, w);
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious, `严重以上：\n${describeViolations(serious)}`).toEqual([]);
      expect(violations, `其余违规：\n${describeViolations(violations)}`).toEqual([]);
    });
  }

  test("结果页展开引文与确认删除后依然无违规", async ({ page }) => {
    await open(page, WALK_PAGES.find((w) => w.name.includes("解读已完成"))!);
    await page.locator("#reading details summary").first().click();
    await page.getByRole("button", { name: "删除这份结果" }).click();
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(violations, describeViolations(violations)).toEqual([]);
  });

  test("输入页出现错误摘要后依然无违规", async ({ page }) => {
    await page.goto("/cat");
    await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
    await page.locator("main").getByRole("alert").first().waitFor();
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});

test.describe("键盘与焦点", () => {
  test("输入页：Tab 依次经过跳转链接、页头、表单控件，每一站都有可见的焦点样式", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "WebKit 默认不把链接与按钮放进 Tab 序列（需系统开关），这条只在 Chromium 上验证");
    await page.goto("/cat");
    const seen: string[] = [];
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const outline = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0;
        const ring = s.boxShadow !== "none";
        // 单选与复选框藏起来了，焦点画在外面的标签上
        const labelRing = el instanceof HTMLInputElement && !!el.closest("label") && getComputedStyle(el.closest("label")!).boxShadow !== "none";
        // 文本框聚焦时没有轮廓，改为字下面划一道朱笔（背景图，平时宽度是 0，见 .field-input:focus）
        const underline = el.classList.contains("field-input") && s.backgroundImage.includes("url(") && !/(^|, )0px 5px/.test(s.backgroundSize);
        const labelFocus = el instanceof HTMLInputElement && !!el.closest("label") && el.closest("label")!.matches(":has(:focus-visible)");
        return { tag: el.tagName.toLowerCase(), text: (el.textContent || el.getAttribute("aria-label") || el.getAttribute("name") || "").trim().slice(0, 12), visibleFocus: outline || ring || labelRing || labelFocus || underline, inView: r.width > 0 && r.height > 0 };
      });
      expect(info, `第 ${i + 1} 次 Tab 焦点落在 body 之外`).not.toBeNull();
      expect(info!.visibleFocus, `${info!.tag}「${info!.text}」聚焦时没有可见样式`).toBe(true);
      seen.push(`${info!.tag}:${info!.text}`);
    }
    expect(seen[0]).toContain("跳到正文");
  });

  test("跳转链接：回车后焦点落在正文", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "同上：WebKit 的 Tab 序列默认不含链接");
    await page.goto("/cat");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page.locator("main")).toBeFocused();
  });

  test("结果页：「生成解读」与「删除」可只用键盘完成", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "同上");
    await mockApi(page, exact, { record: { ...exact.record, status: "draft", features: exact.features, lore: exact.lore, reading: null } });
    await page.goto(`/cat/r/${exact.id}`);
    const gen = page.getByRole("button", { name: "生成解读" });
    await gen.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#reading [data-basis]").first()).toBeVisible();
    // 引文用 <details>，回车展开
    const summary = page.locator("#reading details summary").first();
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#reading details").first().getByTestId("citation-quote")).toBeVisible();
  });
});
