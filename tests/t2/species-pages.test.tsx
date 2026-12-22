import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { listCopySpecies, loadCopy } from "@/components/copy/load";
import { LEGAL_SECTION_KEYS } from "@/components/copy/schema";
import AboutPage, { generateMetadata as aboutMetadata } from "@/app/[species]/about/page";
import LegalPage, { generateMetadata as legalMetadata } from "@/app/[species]/legal/page";
import InputPage, { generateMetadata as inputMetadata } from "@/app/[species]/page";
import NotFound from "@/app/not-found";
import ResultPage from "@/app/[species]/r/[id]/page";

// 客户端组件里的 useRouter 在没有路由上下文时拿到空值；这里只渲染首屏静态标记，给个空壳即可
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined, back: () => undefined, prefetch: () => undefined }),
}));

const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

const params = (species: string) => ({ params: Promise.resolve({ species }) });
const resultParams = (species: string, id: string) => ({ params: Promise.resolve({ species, id }) });

async function pages(species: string) {
  return {
    input: text(renderToStaticMarkup(await InputPage(params(species)))),
    about: text(renderToStaticMarkup(await AboutPage(params(species)))),
    legal: text(renderToStaticMarkup(await LegalPage(params(species)))),
    result: text(renderToStaticMarkup(await ResultPage(resultParams(species, "someResultId0000001")))),
  };
}

describe("加物种只补数据：页面全部由各自的 copy.json 驱动", () => {
  it("至少登记了两个物种（真物种加狗桩）", () => {
    expect(listCopySpecies().length).toBeGreaterThanOrEqual(2);
  });

  for (const id of listCopySpecies()) {
    it(`${id}：输入、关于、免责与隐私、结果四类页面都能渲染，标题来自自己的文案`, async () => {
      const copy = loadCopy(id)!;
      const p = await pages(id);
      expect(p.input).toContain(copy.input.title);
      expect(p.input).toContain(copy.input.name.label);
      expect(p.about).toContain(copy.info.about.title);
      expect(p.legal).toContain(copy.info.legal.title);
      expect(p.result).toContain(copy.result.loading);
    });
  }

  it("狗桩的页面里没有猫的任何字样，真物种的页面里没有狗桩的字样", async () => {
    const dog = await pages("fixture-dog");
    for (const [name, t] of Object.entries(dog)) expect(t, `狗桩 ${name} 页漏出了「猫」`).not.toContain("猫");
    const cat = await pages("cat");
    for (const [name, t] of Object.entries(cat)) {
      expect(t, `猫 ${name} 页漏出了狗桩字样`).not.toContain("狗");
      expect(t).not.toContain("测试书");
    }
  });
});

describe("信息页（验收：三类声明、纯静态、不放运营方信息）", () => {
  for (const id of listCopySpecies()) {
    it(`${id}：免责声明与隐私说明含「仅供娱乐」「照片不保存」「数据发往模型」`, async () => {
      const { legal } = await pages(id);
      for (const must of ["仅供娱乐", "照片不保存", "数据发往模型"]) expect(legal).toContain(must);
      // 一页：章节按固定顺序，且都有锚点
      const markup = renderToStaticMarkup(await LegalPage(params(id)));
      for (const key of LEGAL_SECTION_KEYS) expect(markup).toContain(`id="${key}"`);
    });

    it(`${id}：信息页没有运营方信息字段（备案号、联系方式、主体名称）`, async () => {
      const { about, legal } = await pages(id);
      for (const t of [about, legal]) {
        expect(t).not.toMatch(/备案|ICP|联系电话|联系邮箱|客服|公司|主体/);
        expect(t).not.toMatch(/[\w.-]+@[\w.-]+\.\w+/);
        expect(t).not.toMatch(/1[3-9]\d{9}/);
      }
    });
  }

  it("信息页有页内目录，键盘可达，章节标题与锚点一一对应", async () => {
    const markup = renderToStaticMarkup(await LegalPage(params("cat")));
    for (const key of LEGAL_SECTION_KEYS) {
      expect(markup).toContain(`href="#${key}"`);
      expect(markup).toContain(`aria-labelledby="${key}-title"`);
    }
  });
});

describe("站点级 404：直接列出物种入口", () => {
  it("每个登记过文案的物种一个入口（文字取自各自的 home.enter），另带回首页；没有英文默认页", async () => {
    const markup = renderToStaticMarkup(await NotFound());
    const plain = text(markup);
    expect(plain).toContain("找不到这一页");
    expect(plain).not.toContain("This page could not be found");
    for (const id of listCopySpecies()) {
      const { enter } = loadCopy(id)!.home;
      expect(markup, `${id} 的入口链接`).toMatch(new RegExp(`<a[^>]*href="/${id}"[^>]*>${enter}</a>`));
    }
    expect(markup).toMatch(/<a[^>]*href="\/"[^>]*>回到首页<\/a>/);
  });

  it("入口和回首页都是 .btn（最小高 2.75rem = 44px，触控目标够大）", async () => {
    const markup = renderToStaticMarkup(await NotFound());
    const links = [...markup.matchAll(/<a [^>]*>/g)].map((m) => m[0]).filter((a) => /href="\/[^"]*"/.test(a) && !a.includes("#main") && !a.includes("skip-link"));
    const buttons = links.filter((a) => a.includes('class="btn '));
    // 页头品牌链接之外，入口数加回首页
    expect(buttons.length).toBe(listCopySpecies().length + 1);
  });
});

describe("免责页的 meta description", () => {
  for (const id of listCopySpecies()) {
    it(`${id}：60 到 90 字，概括「仅供娱乐、照片不保存、数据发往模型」三类声明，且比 lead 长`, async () => {
      const copy = loadCopy(id)!;
      const meta = await legalMetadata(params(id));
      const description = String(meta.description);
      const n = [...description].length;
      expect(n, description).toBeGreaterThanOrEqual(60);
      expect(n, description).toBeLessThanOrEqual(90);
      expect(description).toBe(copy.info.legal.description);
      expect(description).not.toBe(copy.info.legal.lead);
      expect(description).toContain("仅供娱乐");
      expect(description).toContain("不保存");
      expect(description).toContain("模型");
    });
  }
});

describe("输入页与关于页的 meta description", () => {
  for (const id of listCopySpecies()) {
    it(`${id}：50 到 90 字，专为搜索摘要与分享预览写的，不是页面上导语的复述`, async () => {
      const copy = loadCopy(id)!;
      const input = await inputMetadata(params(id));
      const about = await aboutMetadata(params(id));
      expect(input.description).toBe(copy.input.description);
      expect(about.description).toBe(copy.info.about.description);
      for (const d of [String(input.description), String(about.description)]) {
        const n = [...d].length;
        expect(n, d).toBeGreaterThanOrEqual(50);
        expect(n, d).toBeLessThanOrEqual(90);
      }
      expect(input.description).not.toBe(copy.input.intro);
      expect(about.description).not.toBe(copy.info.about.lead);
      // 说得出这一页能做什么 / 讲了什么
      expect(String(input.description)).toMatch(/生日/);
      expect(String(input.description)).toContain("仅供娱乐");
      expect(String(about.description)).toMatch(/时柱/);
    });
  }
});
