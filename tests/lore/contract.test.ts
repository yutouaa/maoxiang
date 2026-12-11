import { describe, expect, it } from "vitest";
import { catFixtures } from "../../fixtures";
import { loreResultSchema, type FeaturesJSON } from "../../lib/contracts";
import { createLoreMatcher, describeHits } from "../../lib/lore";
import { ROOT, SPECIES } from "./helpers";

const matcher = createLoreMatcher({ root: ROOT });
const featuresOf = (...pairs: [string, string][]): FeaturesJSON => ({
  ...catFixtures.exact.features,
  features: pairs.map(([feature, value]) => ({ feature, value, confidence: 0.9, source: "model" as const })),
});

describe("契约的古籍匹配器", () => {
  it("返回值符合 LoreResult（严格对象：不带内部字段）", () => {
    for (const s of Object.values(catFixtures)) {
      const r = matcher.match(SPECIES, s.features);
      expect(loreResultSchema.safeParse(r).success).toBe(true);
      for (const h of r.hits) expect(Object.keys(h).sort()).toEqual(["citation", "entryId", "matched", "polarity", "quote", "strength"]);
    }
  });

  it("样例里 T1 手写的三条命中，真实匹配器都命中", () => {
    const ids = matcher.match(SPECIES, catFixtures.exact.features).hits.map((h) => h.entryId);
    for (const h of catFixtures.exact.lore.hits) expect(ids).toContain(h.entryId);
  });

  it("没有特征（null 或空）时没有命中", () => {
    expect(matcher.match(SPECIES, null).hits).toEqual([]);
    expect(matcher.match(SPECIES, featuresOf()).hits).toEqual([]);
  });

  it("词表之外的特征与取值不产生命中，也不报错", () => {
    expect(matcher.match(SPECIES, featuresOf(["瞳孔", "圆"], ["毛色", "彩虹色"])).hits).toEqual([]);
  });

  it("没有古籍数据的物种：没有命中，不抛异常", () => {
    expect(matcher.match("zz-empty", catFixtures.exact.features)).toEqual({ schemaVersion: 1, species: "zz-empty", hits: [] });
    expect(matcher.isKnownFeatureValue("zz-empty", "毛色", "纯白")).toBe(false);
  });

  it("引文逐字取自数据，不含被过滤的条目", () => {
    const r = matcher.match(SPECIES, catFixtures.exact.features);
    for (const h of r.hits) {
      expect(h.polarity).not.toBe("贬");
      expect(h.quote.length).toBeGreaterThan(0);
    }
  });

  it("isKnownFeatureValue：认原子取值、别名与「其他」，不认词表外的", () => {
    expect(matcher.isKnownFeatureValue(SPECIES, "毛色", "纯白")).toBe(true);
    expect(matcher.isKnownFeatureValue(SPECIES, "毛色", "白色")).toBe(true);
    expect(matcher.isKnownFeatureValue(SPECIES, "毛色", "其他")).toBe(true);
    expect(matcher.isKnownFeatureValue(SPECIES, "毛色", "彩虹色")).toBe(false);
    expect(matcher.isKnownFeatureValue(SPECIES, "瞳孔", "圆")).toBe(false);
  });

  it("同一输入重复调用，结果逐字节一致", () => {
    const a = JSON.stringify(matcher.match(SPECIES, catFixtures.exact.features));
    const b = JSON.stringify(matcher.match(SPECIES, catFixtures.exact.features));
    expect(a).toBe(b);
  });
});

describe("还原命中详情", () => {
  it("补上雅号与尚未确认的条件，命中的强弱与顺序以传入的为准", () => {
    const features = featuresOf(["毛色", "纯貍"], ["斑纹", "虎纹"], ["头面形", "圆"]);
    const result = matcher.match(SPECIES, features);
    const details = describeHits(SPECIES, result.hits, features, { root: ROOT });
    expect(details.map((d) => d.entryId)).toEqual(result.hits.map((h) => h.entryId));
    expect(details.map((d) => d.strength)).toEqual(result.hits.map((h) => h.strength));
    const weak = details.find((d) => d.strength === "partial");
    expect(weak?.unmatched.length).toBeGreaterThan(0);
    expect(details.some((d) => d.entryName !== null)).toBe(true);
  });

  it("找不到详情的命中：雅号为空、没有未确认项，其余原样", () => {
    const hit = matcher.match(SPECIES, catFixtures.exact.features).hits[0];
    const [d] = describeHits(SPECIES, [hit], featuresOf(), { root: ROOT });
    expect(d.entryName).toBeNull();
    expect(d.unmatched).toEqual([]);
    expect(d.quote).toBe(hit.quote);
  });

  it("没有命中时不加载任何东西", () => {
    expect(describeHits("zz-empty", [], null)).toEqual([]);
  });
});
