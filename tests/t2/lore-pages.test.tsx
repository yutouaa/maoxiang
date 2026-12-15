import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import LoreEntryPage, { generateMetadata, generateStaticParams } from "@/app/[species]/lore/[id]/page";
import LorePage from "@/app/[species]/lore/page";
import { loadDisplayLore } from "@/components/lore/load";
import { META_EXCERPT_MAX, quoteExcerpt } from "@/components/lore/meta";

// 条目页验收：条目页数量等于可展示条数；跳过 site_hidden、贬义与暂不展示的条目；原文逐字。
// 可展示条数这里不用 lib/lore 的过滤，而是直接读数据文件、自己数一遍，这样加载层的过滤写错了也会被发现。
interface RawEntry {
  id: string;
  quote: string;
  polarity: string;
  site_hidden?: boolean;
}
function rawEntries(dir: string): RawEntry[] {
  return readdirSync(dir)
    .filter((n) => /^03-条目-.+\.json$/.test(n))
    .flatMap((n) => JSON.parse(readFileSync(path.join(dir, n), "utf8")) as RawEntry[]);
}
const catDir = path.join(process.cwd(), "species", "cat", "lore");
const raw = rawEntries(catDir);
const shown = raw.filter((e) => !e.site_hidden && (e.polarity === "褒" || e.polarity === "中性"));
const hidden = raw.filter((e) => !shown.includes(e));

const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

describe("古籍条目页（猫）", () => {
  const params = generateStaticParams().filter((p) => p.species === "cat");

  it("条目页数量等于可展示条数，且没有隐藏、贬义条目的页面", () => {
    expect(shown.length).toBeGreaterThan(0);
    expect(hidden.length).toBeGreaterThan(0);
    expect(params.length).toBe(shown.length);
    expect(new Set(params.map((p) => p.id))).toEqual(new Set(shown.map((e) => e.id)));
    for (const h of hidden) expect(params.some((p) => p.id === h.id), `${h.id} 不该有页面`).toBe(false);
  });

  it("每个条目页都逐字显示原文（quote 字段原样输出）", async () => {
    for (const e of shown) {
      const markup = renderToStaticMarkup(await LoreEntryPage({ params: Promise.resolve({ species: "cat", id: e.id }) }));
      const m = markup.match(/data-testid="lore-quote"[^>]*>([\s\S]*?)<\/blockquote>/);
      expect(m, `${e.id} 缺原文块`).not.toBeNull();
      expect(text(m![1]), `${e.id} 原文被改动`).toBe(e.quote);
    }
  });

  it("隐藏与贬义条目的编号访问得到 404", async () => {
    for (const h of hidden.slice(0, 5)) {
      await expect(LoreEntryPage({ params: Promise.resolve({ species: "cat", id: h.id }) })).rejects.toThrow();
    }
    await expect(LoreEntryPage({ params: Promise.resolve({ species: "cat", id: "no-such-entry" }) })).rejects.toThrow();
  });

  it("总表列出全部可展示条目，条数写在页首；贬义条目的原文一条也没有", async () => {
    const markup = renderToStaticMarkup(await LorePage({ params: Promise.resolve({ species: "cat" }) }));
    expect(markup.match(/data-testid="lore-item"/g)?.length).toBe(shown.length);
    expect(text(markup)).toContain(`共 ${shown.length} 条`);
    for (const e of shown) expect(markup).toContain(`/cat/lore/${e.id}"`);
    for (const h of hidden) expect(text(markup), `${h.id} 的原文出现在总表里`).not.toContain(h.quote);
  });

  it("相关条文的链接只指向可展示的条目", async () => {
    const index = loadDisplayLore("cat")!;
    for (const e of index.entries) {
      const markup = renderToStaticMarkup(await LoreEntryPage({ params: Promise.resolve({ species: "cat", id: e.id }) }));
      const links = [...markup.matchAll(/href="\/cat\/lore\/([^"]+)"/g)].map((m) => m[1]);
      for (const id of links) expect(index.byId.has(id), `${e.id} 链到了不可展示的 ${id}`).toBe(true);
    }
  });
});

describe("条目页的 title 与 description", () => {
  const meta = async (species: string, id: string) => {
    const m = await generateMetadata({ params: Promise.resolve({ species, id }) });
    return { title: String(m.title), description: String(m.description) };
  };

  it("title 带书名；description 是「《书名》门类条文：原文摘录」，每条两者都不相同", async () => {
    const index = loadDisplayLore("cat")!;
    for (const e of index.entries) {
      const { title, description } = await meta("cat", e.id);
      expect(title, `${e.id} title 缺书名`).toMatch(new RegExp(`（《${e.book}》）$`));
      expect(description.startsWith(`《${e.book}》${e.men}条文：`), `${e.id} description 开头`).toBe(true);
      expect(description, `${e.id} title 与 description 相同`).not.toBe(title);
      // 摘录是原文的逐字前缀（短条目整段），不超过上限
      const excerpt = description.slice(`《${e.book}》${e.men}条文：`.length).replace(/…$/, "");
      expect(e.quote.startsWith(excerpt), `${e.id} 摘录不是原文的前缀`).toBe(true);
      expect([...excerpt].length).toBeLessThanOrEqual(META_EXCERPT_MAX);
    }
  });

  it("有名号的条目标题仍是名号，没有名号的取原文开头", async () => {
    const index = loadDisplayLore("cat")!;
    const named = index.entries.find((e) => e.entry_name)!;
    const unnamed = index.entries.find((e) => !e.entry_name)!;
    expect((await meta("cat", named.id)).title).toBe(`${named.entry_name}（《${named.book}》）`);
    expect((await meta("cat", unnamed.id)).title).toContain(`《${unnamed.book}》`);
  });

  it("摘录：短的整段用；超长的在上限内的标点处截断，只取前缀，末尾加省略号", () => {
    expect(quoteExcerpt("纯白者，名“一块玉”")).toBe("纯白者，名“一块玉”");
    const long = `${"甲乙丙丁戊己庚辛壬癸".repeat(3)}，${"子丑寅卯辰巳午未申酉戌亥".repeat(8)}`;
    const cut = quoteExcerpt(long);
    expect(cut.endsWith("…")).toBe(true);
    expect(long.startsWith(cut.slice(0, -1))).toBe(true);
    expect([...cut].length).toBeLessThanOrEqual(META_EXCERPT_MAX);
    expect(cut).toBe(`${"甲乙丙丁戊己庚辛壬癸".repeat(3)}…`);
    // 没有标点可断时硬截到上限
    expect([...quoteExcerpt("字".repeat(200))].length).toBe(META_EXCERPT_MAX + 1);
  });

  it("狗桩的条目页描述也由它自己的数据生成，没有猫", async () => {
    const [first] = generateStaticParams().filter((p) => p.species === "fixture-dog");
    const { title, description } = await meta("fixture-dog", first.id);
    expect(title + description).not.toContain("猫");
    expect(description).toContain("《测试书》");
  });

  it("不存在的条目没有 metadata", async () => {
    expect(await generateMetadata({ params: Promise.resolve({ species: "cat", id: "no-such-entry" }) })).toEqual({});
  });
});

describe("加物种只补数据：狗桩也有条目页", () => {
  it("狗桩的条目页由它自己的古籍目录生成，页面里没有猫", async () => {
    const dogParams = generateStaticParams().filter((p) => p.species === "fixture-dog");
    expect(dogParams.length).toBe(2);
    const list = text(renderToStaticMarkup(await LorePage({ params: Promise.resolve({ species: "fixture-dog" }) })));
    expect(list).not.toContain("猫");
    const entry = text(renderToStaticMarkup(await LoreEntryPage({ params: Promise.resolve({ species: "fixture-dog", id: dogParams[0].id }) })));
    expect(entry).not.toContain("猫");
  });
});
