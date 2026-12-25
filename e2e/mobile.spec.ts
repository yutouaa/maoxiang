import { expect, test, type Page } from "@playwright/test";
import { catFixtures } from "./support/fixtures";
import { mockApi } from "./support/mock-api";
import { WALK_PAGES } from "./support/walkthrough";
import { makeJpeg } from "./support/photos";

/**
 * T2-5 手机走查。同一份用例跑在小屏 / 大屏安卓、平板竖放（Chromium）与 iPhone 小屏 / 大屏（WebKit，E2E_WEBKIT=1）上。
 * 真机验证不在本期范围，这里只覆盖设备模拟能验证的：不横向溢出、允许缩放、触控目标够大、主流程在窄屏走得通。
 */
const exact = catFixtures.exact;
const NOW = new Date("2026-12-10T04:00:00Z");

async function openWalkPage(page: Page, w: (typeof WALK_PAGES)[number]) {
  await w.setup?.(page);
  const res = await page.goto(w.path);
  expect(res?.status(), `${w.name} 的 HTTP 状态`).toBe(w.status ?? 200);
  if (w.act) {
    await page.locator("main h1").first().waitFor();
    await w.act(page);
  }
  await page.locator(w.ready).first().waitFor();
}

test.describe("手机走查：每个页面与状态", () => {
  for (const w of WALK_PAGES) {
    test.describe(w.name, () => {
      test.beforeEach(async ({ page }) => {
        await page.clock.setFixedTime(NOW);
        await openWalkPage(page, w);
      });

      test("不横向溢出：任何元素都不超出屏宽", async ({ page }) => {
        const result = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const over: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>("body *")) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const style = getComputedStyle(el);
            if (style.position === "fixed" || style.visibility === "hidden") continue;
            // 自己能横向滚动的容器（如宽表格）允许内容超出，但容器本身不能超
            if (r.right > vw + 1 || r.left < -1) {
              const clipped = (e: Element | null): boolean => {
                for (let p = e?.parentElement; p; p = p.parentElement) {
                  const o = getComputedStyle(p).overflowX;
                  if (o === "auto" || o === "scroll" || o === "hidden") return true;
                }
                return false;
              };
              if (!clipped(el)) over.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} 右缘 ${Math.round(r.right)} / 屏宽 ${vw}`);
            }
          }
          return { vw, scrollWidth: document.documentElement.scrollWidth, over: over.slice(0, 5) };
        });
        expect(result.over, "超出屏宽的元素").toEqual([]);
        expect(result.scrollWidth, "页面出现横向滚动").toBeLessThanOrEqual(result.vw + 1);
      });

      test("按钮、表单控件与独立链接的触控高度不低于 44px", async ({ page }) => {
        const small = await page.evaluate(() => {
          const out: string[] = [];
          const sel = 'button, select, input:not([type="hidden"]):not([type="file"]), textarea, summary, [role="button"], a';
          for (const found of document.querySelectorAll<HTMLElement>(sel)) {
            // 单选与复选框本身藏起来，点的是外面的标签：量标签
            const isCheck = found instanceof HTMLInputElement && (found.type === "radio" || found.type === "checkbox");
            const el = (isCheck ? found.closest("label") ?? document.querySelector<HTMLElement>(`label[for="${found.id}"]`) : found) ?? found;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const style = getComputedStyle(el);
            if (style.visibility === "hidden" || style.display === "none") continue;
            // 跳转链接平时挪出屏外，聚焦时才出现，不算
            if (el.classList.contains("skip-link")) continue;
            // 夹在整段文字里的行内链接按 WCAG 豁免；独立成块或在导航、页脚里的链接要够大
            if (el.tagName === "A") {
              const p = el.closest("p, li, td, dd");
              const inline = p && p.textContent && p.textContent.trim().length > (el.textContent ?? "").trim().length + 8 && !el.closest("nav, footer, header");
              if (inline) continue;
            }
            if (r.height < 43.5) out.push(`${el.tagName.toLowerCase()} 「${(el.textContent || el.getAttribute("aria-label") || el.getAttribute("name") || "").trim().slice(0, 16)}」 高 ${Math.round(r.height)}`);
          }
          return out;
        });
        expect(small, "触控高度不足的控件").toEqual([]);
      });

      test("允许缩放：viewport 不带 maximum-scale 与 user-scalable=no", async ({ page }) => {
        const content = await page.locator('meta[name="viewport"]').getAttribute("content");
        expect(content).toContain("width=device-width");
        expect(content).not.toMatch(/maximum-scale|user-scalable\s*=\s*(no|0)/i);
      });

      test("语言标注为简体中文，页面有且仅有一个一级标题", async ({ page }) => {
        await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
        await expect(page.locator("main h1")).toHaveCount(1);
      });
    });
  }
});

test.describe("手机走查：主流程", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(NOW);
  });

  test("输入页起盘 → 结果页 → 生成解读 → 分享面板，全程在窄屏里走通，分享卡不撑出屏宽", async ({ page }) => {
    await mockApi(page, exact, { record: { ...exact.record, status: "draft", features: null, lore: null, reading: null } });
    await page.goto("/cat", { waitUntil: "networkidle" }); // 等脚本到齐、页面接管之后再填，免得填的内容在接管时被清掉
    await page.getByLabel("猫名").fill("雪团");
    await page.getByLabel("出生日期：年").selectOption("2024");
    await page.getByLabel("出生日期：月").selectOption("5");
    await page.getByLabel("出生日期：日").selectOption("20");
    await page.getByText("母", { exact: true }).click();
    await page.getByRole("button", { name: "起盘 · 立三柱" }).click();

    await expect(page).toHaveURL(new RegExp(`/cat/r/${exact.id}$`));
    await expect(page.locator("main h1")).toHaveText("雪团的命盘");
    // 不用滑动就够得着：按钮吸在屏幕底部，页面上只有这一个
    await expect(page.getByRole("button", { name: "生成解读" })).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("generate-bar")).toContainText("还没有面相特征");
    await page.getByRole("button", { name: "生成解读" }).click();
    await expect(page.getByTestId("generate-bar")).toHaveCount(0);
    // 生成后面相锁定：没有改选、补选、补传
    await expect(page.locator("#features").getByRole("button")).toHaveCount(0);
    const panel = page.getByTestId("share-card-panel");
    await expect(panel).toBeVisible();
    await panel.scrollIntoViewIfNeeded();
    const box = await panel.getByTestId("share-card-image").boundingBox();
    const vw = page.viewportSize()!.width;
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(vw);
    // 保存入口在屏内可点
    await expect(panel.getByRole("link", { name: "保存卡片" })).toBeVisible();
  });

  test("输入页：选照片后在窄屏显示预览，且预览不超屏宽", async ({ page }) => {
    await page.goto("/cat");
    await page.getByTestId("photo-input").setInputFiles(await makeJpeg(page, { width: 2400, height: 1800 }));
    const preview = page.locator("form img").first();
    await expect(preview).toBeVisible();
    const box = await preview.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  });
});

test.describe("手机走查：空态与错误态", () => {
  test("不存在的路径给出中文 404，带回首页入口", async ({ page }) => {
    const res = await page.goto("/nope/never");
    expect(res?.status()).toBe(404);
    await expect(page.locator("main h1")).toHaveText("找不到这一页");
    await expect(page.locator("main").getByRole("link", { name: "回到首页" })).toHaveAttribute("href", "/");
  });

  test("未登记的物种同样 404，不显示英文默认页", async ({ page }) => {
    const res = await page.goto("/dog");
    expect(res?.status()).toBe(404);
    await expect(page.locator("body")).not.toContainText("This page could not be found");
    await expect(page.locator("main h1")).toHaveText("找不到这一页");
  });

  test("记录不存在：说明原因并给重新起盘入口", async ({ page }) => {
    await mockApi(page, exact, { record: "missing" });
    await page.goto(`/cat/r/${exact.id}`);
    await expect(page.locator("main h1")).toHaveText("找不到这份结果");
    await expect(page.locator("main").getByRole("link", { name: "重新起盘" })).toBeVisible();
  });
});

test.describe("手机走查：基础 meta 与分享预览", () => {
  test("首页与输入页：有标题、描述、og:title、og:description、og:locale；首页另有 og:image", async ({ page, baseURL }) => {
    for (const path of ["/", "/cat"]) {
      await page.goto(path);
      expect(await page.title(), `${path} 标题`).toContain("毛相");
      expect(await page.locator('meta[name="description"]').getAttribute("content"), `${path} 描述`).toBeTruthy();
      expect(await page.locator('meta[property="og:title"]').getAttribute("content"), `${path} og:title`).toBeTruthy();
      expect(await page.locator('meta[property="og:description"]').getAttribute("content"), `${path} og:description`).toBeTruthy();
      expect(await page.locator('meta[property="og:locale"]').getAttribute("content")).toBe("zh_CN");
    }

    // 首页的分享预览：品牌图，绝对地址（微信、飞书等爬虫只认完整 URL），尺寸 1200×630，推特用大图卡
    await page.goto("/");
    const origin = new URL(baseURL!).origin;
    const image = `${origin}/api/brand/og.png`;
    const meta = (attr: string, key: string) => page.locator(`meta[${attr}="${key}"]`).getAttribute("content");
    expect(await meta("property", "og:image"), "首页 og:image").toBe(image);
    expect(await meta("property", "og:image:width")).toBe("1200");
    expect(await meta("property", "og:image:height")).toBe("630");
    expect(await meta("property", "og:image:alt"), "首页 og:image:alt").toBeTruthy();
    expect(await meta("name", "twitter:card")).toBe("summary_large_image");
    expect(await meta("name", "twitter:image")).toBe(image);
    // 图真的取得到，是 PNG
    const res = await page.request.get(image);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("image/png");
    expect((await res.body()).subarray(1, 4).toString("latin1")).toBe("PNG");
  });

  test("主题色 meta 已设置，页面请求外域为 0", async ({ page, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    const external: string[] = [];
    page.on("request", (r) => {
      const u = r.url();
      if (!u.startsWith("data:") && !u.startsWith("blob:") && new URL(u).origin !== origin) external.push(u);
    });
    await page.goto("/cat", { waitUntil: "networkidle" });
    expect(await page.locator('meta[name="theme-color"]').getAttribute("content")).toBeTruthy();
    expect(external).toEqual([]);
  });
});
