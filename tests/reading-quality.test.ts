// 解读质量：解读里只讲最多两条、引文后补句号、用户改正识别结果的匿名计数。
import { describe, expect, it } from "vitest";
import type { LoreHitDetail } from "@/lib/lore";
import { modelCorrections } from "@/lib/platform/feature-edits";
import { createMemoryStore } from "@/lib/platform/store";
import { createSqliteStore } from "@/lib/platform/sqlite-store";
import { openDatabase } from "@/lib/platform/sqlite";
import { assembleSection, punctuateAfterQuotes } from "@/lib/reading/citations";
import { narratedHits } from "@/lib/reading/facts";

const hit = (entryId: string, strength: "full" | "partial", feature = "毛色"): LoreHitDetail =>
  ({ entryId, strength, matched: [{ feature, value: "x" }], unmatched: [] }) as unknown as LoreHitDetail;

describe("解读里讲哪几条", () => {
  it("强相合最多两条，第二条优先讲另一个特征", () => {
    const hits = [hit("a", "full"), hit("b", "full"), hit("c", "full", "眼色"), hit("d", "partial")];
    expect(narratedHits(hits).map((h) => h.entryId)).toEqual(["a", "c"]);
    expect(narratedHits([hit("a", "full"), hit("b", "full")]).map((h) => h.entryId)).toEqual(["a", "b"]);
    expect(narratedHits([hit("a", "full"), hit("d", "partial")]).map((h) => h.entryId)).toEqual(["a"]);
  });

  it("一条强相合都没有时带一条弱相合；什么都没有就是空", () => {
    expect(narratedHits([hit("d", "partial"), hit("e", "partial")]).map((h) => h.entryId)).toEqual(["d"]);
    expect(narratedHits([])).toEqual([]);
  });
});

describe("引文后的标点", () => {
  const source = { id: "a", quote: "纯白而尾独黑者，名雪里拖枪，最吉", book: "猫苑", layer: "相猫经原文" };

  it("后面直接接评语时补句号，原文一个字不动", () => {
    const { blocks } = assembleSection("《猫苑》云：〔引:a〕此条与它相合。", new Map([["a", source]]));
    expect(blocks[0].text).toBe(`《猫苑》云：「${source.quote}」。此条与它相合。`);
  });

  it("已有标点、同一句话接着说、引文自带句号时都不加", () => {
    expect(punctuateAfterQuotes("「甲」，说的是它。", ["「甲」"])).toBe("「甲」，说的是它。");
    expect(punctuateAfterQuotes("「甲」之说正合它。", ["「甲」"])).toBe("「甲」之说正合它。");
    expect(punctuateAfterQuotes("「甲。」此条相合。", ["「甲。」"])).toBe("「甲。」此条相合。");
    expect(punctuateAfterQuotes("「甲」", ["「甲」"])).toBe("「甲」");
  });
});

describe("改正识别结果的匿名计数", () => {
  const model = (feature: string, value: string) => ({ feature, value, confidence: 0.9, source: "model" as const });

  it("改值、去掉、补上都记；没动的、模型没跑过的不记", () => {
    const before = [model("毛色", "纯貍"), model("眼色", "金"), model("尾", "长")];
    const after = [
      { feature: "毛色", value: "纯黄" },
      { feature: "尾", value: "长" },
      { feature: "耳", value: "大" },
    ];
    expect(modelCorrections(before, after, true)).toEqual([
      { feature: "毛色", from: "纯貍", to: "纯黄" },
      { feature: "眼色", from: "金", to: "" },
      { feature: "耳", from: "", to: "大" },
    ]);
    expect(modelCorrections(before, after, false)).toEqual([]);
  });

  it("一次勾上三个以上的不记：取值的组合数没有上限，计数表会越长越大", () => {
    const pick = (n: number) => ["纯黄", "纯黑", "纯白", "三花"].slice(0, n).map((value) => ({ feature: "毛色", value }));
    expect(modelCorrections([model("毛色", "纯貍")], pick(3), true)).toHaveLength(1);
    expect(modelCorrections([model("毛色", "纯貍")], pick(4), true)).toEqual([]);
  });

  it("用户自己选过的再改，不算纠正模型", () => {
    const before = [{ feature: "毛色", value: "纯黄", confidence: 1, source: "user" as const }];
    expect(modelCorrections(before, [{ feature: "毛色", value: "纯黑" }], true)).toEqual([]);
  });

  it.each([
    ["内存", () => createMemoryStore()],
    ["SQLite", () => createSqliteStore(openDatabase(":memory:"))],
  ])("%s存储按取值累加", (_name, make) => {
    const store = make();
    const edit = { feature: "毛色", from: "纯貍", to: "纯黄" };
    store.countFeatureEdits("cat", [edit, { feature: "眼色", from: "金", to: "" }]);
    store.countFeatureEdits("cat", [edit]);
    expect(store.featureEditCounts("cat")).toEqual([
      { ...edit, count: 2 },
      { feature: "眼色", from: "金", to: "", count: 1 },
    ]);
    expect(store.featureEditCounts("_fixture-dog")).toEqual([]);
    store.close();
  });
});
