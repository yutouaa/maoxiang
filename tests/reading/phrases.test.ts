import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { loadLore, loadLoreMatcher } from "../../lib/lore";
import {
  ELEMENTS,
  MAX_PHRASE_CHARS,
  RELATION_TYPES,
  SEASON_STATES,
  TEN_GODS,
  allPhraseTexts,
  clearReadingCache,
  findRedlines,
  loadPhrases,
  loadRedline,
  parsePhrases,
  parseRedline,
  type PhraseLibrary,
  type Redline,
} from "../../lib/reading";
import { ROOT, SPECIES } from "../lore/helpers";

let lib: PhraseLibrary;
let redline: Redline;
beforeAll(() => {
  clearReadingCache();
  lib = loadPhrases(SPECIES, ROOT);
  redline = loadRedline(SPECIES, ROOT);
});

const raw = () => JSON.parse(readFileSync(path.join(ROOT, "species", SPECIES, "rules", "phrases.json"), "utf8"));

describe("推演短语库", () => {
  it("覆盖 10 个十神，每个十神有总评、流年、流月三条；冲合刑害破各配年月日；旺相休囚死、五行齐全", () => {
    expect(Object.keys(lib.tenGods).sort()).toEqual([...TEN_GODS].sort());
    for (const god of TEN_GODS) {
      for (const slot of ["overview", "year", "month"] as const) {
        expect(lib.tenGods[god][slot].length, `${god}.${slot}`).toBeGreaterThan(0);
      }
    }
    expect(Object.keys(lib.relations).sort()).toEqual([...RELATION_TYPES].sort());
    expect(Object.keys(lib.seasonState).sort()).toEqual([...SEASON_STATES].sort());
    expect(Object.keys(lib.dayMaster).sort()).toEqual([...ELEMENTS].sort());
  });

  it(`每条不超过 ${MAX_PHRASE_CHARS} 字`, () => {
    for (const { path: p, text } of allPhraseTexts(lib)) {
      expect([...text].length, p).toBeLessThanOrEqual(MAX_PHRASE_CHARS);
    }
  });

  it("全部短语（含状态标签）通过红线词表", () => {
    for (const { path: p, text } of allPhraseTexts(lib)) {
      expect(findRedlines(text, redline), `${p}：${text}`).toEqual([]);
    }
  });

  it("同一个槽位里没有重复的短语（避免两个十神说同样的话）", () => {
    const texts = allPhraseTexts(lib).map((x) => x.text);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it("旺相休囚死的标签里没有「死」「囚」字（给模型看的用标签，不用原字）", () => {
    for (const v of Object.values(lib.seasonState)) {
      expect(v.label).not.toMatch(/[死囚]/);
      expect(v.phrase).not.toMatch(/[死囚]/);
    }
  });

  it("缺十神、超长、多出键都会校验失败，错误信息是中文", () => {
    const missing = raw();
    delete missing.tenGods["正印"];
    expect(() => parsePhrases(missing)).toThrow(/校验失败/);
    const long = raw();
    long.tenGods["比肩"].year = "长".repeat(MAX_PHRASE_CHARS + 1);
    expect(() => parsePhrases(long)).toThrow(/不得超过/);
    const extra = raw();
    extra.relations["冲"].hour = "多出一项";
    expect(() => parsePhrases(extra)).toThrow(Error);
    const extraKey = raw();
    extraKey.tenGods["驳官"] = extraKey.tenGods["正官"];
    expect(() => parsePhrases(extraKey)).toThrow(/多出/);
  });
});

describe("红线词表", () => {
  const sample: Record<string, string> = {
    disease: "它容易生病",
    death: "寿命不长",
    ominous: "今年有灾祸",
    superstition: "请大师来改运",
    absolute: "一定会如此",
    scope: "应带去兽医那里",
  };

  it("每个分组都能拦住对应的例句", () => {
    expect(Object.keys(redline.groups).sort()).toEqual(Object.keys(sample).sort());
    for (const [group, text] of Object.entries(sample)) {
      expect(findRedlines(text, redline).map((h) => h.group), text).toContain(group);
    }
  });

  it("T2 页面扫描词（改运、消灾、化煞、大师）都在表里", () => {
    for (const w of ["改运", "消灾", "化煞", "大师"]) {
      expect(findRedlines(`请${w}`, redline).length, w).toBeGreaterThan(0);
    }
  });

  it("十神「伤官」「七杀」是盘面的技术名词，不算红线；单独写「伤」「杀」「死」仍然拦截", () => {
    expect(findRedlines("伤官外露，七杀当前", redline)).toEqual([]);
    expect(findRedlines("它受伤了", redline).map((h) => h.term)).toContain("伤");
    expect(findRedlines("气绝而死", redline).map((h) => h.term)).toContain("死");
    // 红线词只要超出 exempt 词的范围就算：「伤官」后面接「伤残」
    expect(findRedlines("伤官伤残", redline).map((h) => h.term)).toContain("伤残");
  });

  it("「刑克」「破财」这类复合红线词不会被「刑」「破」的技术名词遮住", () => {
    expect(findRedlines("流年与日支相刑，略有磨合", redline)).toEqual([]);
    expect(findRedlines("主刑克", redline).map((h) => h.term)).toContain("刑克");
    expect(findRedlines("恐破财", redline).map((h) => h.term)).toContain("破财");
  });

  it("命中结果带位置，按位置排序", () => {
    const hits = findRedlines("先说凶，再说灾", redline);
    expect(hits.map((h) => h.term)).toEqual(["凶", "灾"]);
    expect(hits[0].index).toBeLessThan(hits[1].index);
  });

  it("格式不对时报中文错误", () => {
    expect(() => parseRedline({ schemaVersion: 1 })).toThrow(/红线词表格式不对/);
  });
});

describe("可展示引文的红线检查", () => {
  it("可展示的引文里带红线字的只有 3 条，且一条也不会通过匹配展示出来（新增数据要重新评审）", () => {
    const { index } = loadLore(SPECIES, { root: ROOT, config: { showUndecided: false } });
    const flagged = index.entries
      .filter((e) => findRedlines(e.quote + (e.judgment_quote ?? ""), redline).length > 0)
      .map((e) => e.id)
      .sort();
    expect(flagged).toEqual(["maoyuan-maose-097", "maoyuan-xingxiang-013", "maoyuan-xingxiang-032"]);

    // 它们要么被排除，要么条件全部照片确认不了、或没有条件：任何观察组合都不会命中。
    const matcher = loadLoreMatcher(SPECIES, { root: ROOT, config: { showUndecided: false } });
    const matchable = new Set(matcher.model.entries.map((e) => e.entry.id));
    for (const id of flagged) expect(matchable.has(id), id).toBe(false);
  });
});
