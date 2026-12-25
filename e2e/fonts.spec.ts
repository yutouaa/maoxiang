import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { makeJpeg } from "./support/photos";

/**
 * 网页字体分片的请求守卫：页面上写死的字不能落到 rest 片（每个 rest 片都是白下的流量）。
 * 取字规则在 scripts/fonts/web.mjs（页面源码里的短文案、components/site.ts、SEASON_STATES、BASE），
 * 以后改了文案或加了页面，漏字会在这里现形：失败信息里的 rest 片名，用 public/fonts 里的 css 反查是哪个字。
 * 注意：e2e 的服务是 MODEL_MODE=mock，mock 与降级的解读页会出现「貌」（lib/platform/fallback-reading.ts），已并入 BASE。
 */

const FONT_DIR = path.join(process.cwd(), "public", "fonts");
const SLICE = /^\/fonts\/([a-z]+-[a-z0-9-]+)\.([0-9a-f]{8})\.woff2$/;

/** 打开页面（可再做点操作），返回这段时间里请求过的字体片：名字（不含哈希）与文件大小 */
async function fontsOf(page: Page, open: () => Promise<void>) {
  const files = new Set<string>();
  page.on("request", (req) => {
    const p = new URL(req.url()).pathname;
    if (SLICE.test(p)) files.add(p.slice("/fonts/".length));
  });
  await open();
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  const slices = [...files].map((f) => ({ name: f.replace(/\.[0-9a-f]{8}\.woff2$/, ""), bytes: statSync(path.join(FONT_DIR, f)).size }));
  return slices.sort((a, b) => a.name.localeCompare(b.name));
}
const names = (s: { name: string }[]) => s.map((x) => x.name);
/** 标题字由两款小楷拼成（song、youran），同一组片各有一份 */
const TITLE = /^(song|youran)-/;
const titles = (s: { name: string }[]) => names(s).filter((n) => TITLE.test(n));
const pair = (...sets: string[]) => ["song", "youran"].flatMap((f) => sets.map((x) => `${f}-${x}`));
const rest = (s: { name: string }[]) => names(s).filter((n) => /-rest-/.test(n));

test.describe("字体分片：页面上写死的字不拉 rest 片", () => {
  test("首页：标题字只要 title 一片，楷体只要共用片", async ({ page }) => {
    const got = await fontsOf(page, async () => void (await page.goto("/")));
    expect(names(got)).toEqual(["kai-common", ...pair("title")]);
  });

  for (const [name, url, kai, title] of [
    ["起盘页 /cat", "/cat", ["kai-common"], pair("title")],
    ["关于 /cat/about", "/cat/about", ["kai-common", "kai-info", "kai-shared"], pair("shared", "title")],
    ["说明与免责 /cat/legal", "/cat/legal", ["kai-common", "kai-info", "kai-shared"], pair("shared", "title")],
    ["账号页 /account", "/account", ["kai-common", "kai-shared"], ["song-title", "youran-shared", "youran-title"]],
    ["合盘页（没有起过盘的猫）/cat/hepan", "/cat/hepan", ["kai-common", "kai-shared"], pair("title")],
    ["404（回到首页）", "/no-such-page", ["kai-common", "kai-shared"], ["song-title", "youran-shared", "youran-title"]],
    ["不存在的古籍条目（404）", "/cat/lore/no-such-entry", ["kai-common", "kai-shared"], ["song-title", "youran-shared", "youran-title"]],
  ] as const) {
    test(`${name}：标题字只要 ${title.join("、")}，楷体只要 ${kai.map((k) => k.slice(4)).join("、")}`, async ({ page }) => {
      const got = await fontsOf(page, async () => void (await page.goto(url)));
      expect(names(got)).toEqual([...kai, ...title]);
    });
  }

  test("古籍总表与词条页（有雅号、没有雅号）：标题字只有界面那几片与古籍片，都没有 rest", async ({ page }) => {
    const dir = path.join(process.cwd(), "species", "cat", "lore");
    const shown = readdirSync(dir)
      .filter((n) => /^03-条目-.+\.json$/.test(n))
      .flatMap((n) => JSON.parse(readFileSync(path.join(dir, n), "utf8")) as { id: string; entry_name?: string; polarity: string; site_hidden?: boolean }[])
      .filter((e) => !e.site_hidden && (e.polarity === "褒" || e.polarity === "中性"));
    const named = shown.find((e) => e.entry_name)!;
    // 没有雅号的词条，H1 取引文前 16 字，用标题字显示：所以标题字的古籍片里要有引文字
    const unnamed = shown.find((e) => !e.entry_name)!;
    for (const url of ["/cat/lore", `/cat/lore/${named.id}`, `/cat/lore/${unnamed.id}`]) {
      const got = await fontsOf(page, async () => void (await page.goto(url)));
      expect(rest(got), url).toEqual([]);
      expect(titles(got).filter((n) => !pair("title", "shared", "result", "lore").includes(n)), url).toEqual([]);
    }
  });

  test("测验页：标题字用到的生僻字落在细 rest 片里（每片小于 30 KB），不拉古籍片；楷体不要 rest", async ({ page }) => {
    const got = await fontsOf(page, async () => void (await page.goto("/cat/quiz")));
    expect(names(got)).toContain("song-title");
    for (const n of names(got).filter((n) => n.startsWith("kai-"))) expect(["kai-common", "kai-shared", "kai-quiz"], n).toContain(n);
    for (const s of got) {
      if (pair("title", "shared").includes(s.name) || s.name.startsWith("kai-")) continue;
      expect(s.name, "测验页的标题字只落在 rest 片").toMatch(/^(song|youran)-rest-\d+$/);
      expect(s.bytes, s.name).toBeLessThan(30 * 1024);
    }
  });
});

// 三种起盘方式、两性别，十二个月各取一天：盘面那句「在月令中为「旺／相／休／囚／死」」五种都会碰到
const BIRTHS = Array.from({ length: 12 }, (_, i) => {
  const month = i + 1;
  const year = 2018 + (i % 7);
  const day = [3, 9, 15, 21, 27, 12][i % 6];
  const mode = (["exact", "year_month", "adoption"] as const)[i % 3];
  const birth =
    mode === "exact"
      ? { mode, year, month, day }
      : mode === "year_month"
        ? { mode, year, month, adoption: { year: year + 1, month: (month % 12) + 1, day } }
        : { mode, year, month, day };
  return { name: "雪团", sex: (["female", "male", "unknown"] as const)[i % 3], birth };
});

async function createReading(request: APIRequestContext, body: object) {
  const res = await request.post("/api/cat/readings", { data: { schemaVersion: 1, species: "cat", ...body } });
  expect(res.status()).toBe(200);
  return ((await res.json()) as { id: string }).id;
}

test.describe("结果页的字体请求", () => {
  test("十二个生日（三种起盘方式、月令五种旺衰）：标题字只要界面那三片，都没有 rest", async ({ page, request }) => {
    const states = new Set<string>();
    for (const b of BIRTHS) {
      const id = await createReading(request, b);
      const got = await fontsOf(page, async () => {
        await page.goto(`/cat/r/${id}`);
        await page.locator("#chart").waitFor();
      });
      // 只许落在这三片里；某一片这次没有字用到，浏览器不去取，也对
      expect(titles(got).filter((n) => !pair("result", "shared", "title").includes(n)), `${JSON.stringify(b)}`).toEqual([]);
      expect(titles(got), `${JSON.stringify(b)}`).toEqual(expect.arrayContaining(pair("shared", "title")));
      expect(rest(got), `${JSON.stringify(b)}`).toEqual([]);
      const m = (await page.locator("#chart").innerText()).match(/为「(旺|相|休|囚|死)」/);
      if (m) states.add(m[1]);
    }
    // 守卫自己：这十二个生日确实碰到了好几种旺衰，没有只碰「相」「旺」这类原本就在标题里的字
    expect(states.size, `碰到的旺衰：${[...states].join("")}`).toBeGreaterThanOrEqual(3);
  });

  test("猫名里的生僻字只拉细 rest 片：糯米汤圆", async ({ page, request }) => {
    const id = await createReading(request, { name: "糯米汤圆", sex: "female", birth: { mode: "exact", year: 2021, month: 8, day: 9 } });
    const got = await fontsOf(page, async () => {
      await page.goto(`/cat/r/${id}`);
      await page.locator("#chart").waitFor();
    });
    expect(names(got)).toContain("song-title");
    const slices = got.filter((s) => /-rest-/.test(s.name));
    for (const face of ["song", "youran", "kai"]) {
      const own = slices.filter((s) => s.name.startsWith(`${face}-`));
      expect(own.length, `${face}：糯、米、汤三个字，最多三个 rest 片`).toBeLessThanOrEqual(3);
    }
    for (const s of slices) {
      expect(s.bytes, s.name).toBeLessThan(30 * 1024);
    }
  });

  test("带照片生成解读（mock，有引文）：标题字仍只要界面那三片，都没有 rest", async ({ page }) => {
    test.slow();
    await page.goto("/cat");
    await page.getByLabel("猫名").fill("雪团");
    await page.getByText("母", { exact: true }).click();
    await page.getByLabel("出生日期：年").selectOption("2024");
    await page.getByLabel("出生日期：月").selectOption("2");
    await page.getByLabel("出生日期：日").selectOption("29");
    await page.getByTestId("photo-input").setInputFiles(await makeJpeg(page, { width: 1600, height: 1200 }));
    await expect(page.getByText("照片已备好")).toBeVisible();
    await page.getByRole("button", { name: "起盘 · 立三柱" }).click();
    await page.waitForURL(/\/cat\/r\/[A-Za-z0-9_-]+$/);
    const main = page.locator("main");
    await expect(main.locator("#features").getByTestId("feature-status")).not.toContainText("正在识别", { timeout: 15_000 });

    // 从点「生成解读」起记请求：解读里的小节标题、引文都在这之后出现
    const got = await fontsOf(page, async () => {
      await main.getByRole("button", { name: "生成解读" }).click();
      await expect(main.getByTestId("generated-by")).toBeVisible({ timeout: 30_000 });
    });
    expect(await main.locator("q").count(), "解读里要有引文，守卫才有意义").toBeGreaterThan(0);
    expect(rest(got)).toEqual([]);
    expect(titles(got).filter((n) => !pair("result", "shared", "title").includes(n))).toEqual([]);
    // 页面加载时的字体请求也算：刷新后再看一遍
    const reloaded = await fontsOf(page, async () => void (await page.reload()));
    expect(rest(reloaded)).toEqual([]);
    expect(titles(reloaded)).toEqual(pair("result", "shared", "title"));
  });
});

test.describe("字体声明 css：带内容哈希、长期缓存", () => {
  test("layout 的 <link> 带 ?v=内容哈希；带哈希的请求 immutable，裸地址每次核对；woff2 一样 immutable", async ({ page, request }) => {
    await page.goto("/cat");
    const hrefs = await page.locator('link[rel="stylesheet"][href^="/fonts/"]').evaluateAll((els) => els.map((e) => e.getAttribute("href")!));
    expect(hrefs.map((h) => h.split("?")[0]).sort()).toEqual(["/fonts/kai.css", "/fonts/song.css"]);
    for (const href of hrefs) {
      const [pathname, query] = href.split("?");
      const res = await request.get(href);
      expect(res.status(), href).toBe(200);
      expect(res.headers()["cache-control"], href).toBe("public, max-age=31536000, immutable");
      const hash = createHash("sha256").update(await res.body()).digest("hex").slice(0, 8);
      expect(query, "?v= 是当前内容的哈希").toBe(`v=${hash}`);
      expect(hash).toBe(createHash("sha256").update(readFileSync(path.join(FONT_DIR, path.basename(pathname)))).digest("hex").slice(0, 8));
      // css 里指向的第一片 woff2
      const woff = (await res.text()).match(/url\("(\/fonts\/[^"]+\.woff2)"\)/)![1];
      const w = await request.get(woff);
      expect(w.status(), woff).toBe(200);
      expect(w.headers()["cache-control"], woff).toBe("public, max-age=31536000, immutable");
      // 读不到哈希时退回的裸地址：不能被当成永不过期
      const bare = await request.get(pathname);
      expect(bare.headers()["cache-control"] ?? "", pathname).not.toContain("immutable");
    }
  });
});
