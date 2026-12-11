import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { listCopySpecies, loadCopy } from "@/components/copy/load";
import { LEGAL_SECTION_KEYS } from "@/components/copy/schema";
import AboutPage from "@/app/[species]/about/page";
import LegalPage from "@/app/[species]/legal/page";
import InputPage from "@/app/[species]/page";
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
