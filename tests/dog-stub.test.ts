import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loreEntrySchema } from "@/lib/contracts";
import { loadLoreFromDir } from "@/lib/lore";
import { getSpeciesPack } from "@/lib/species";

/**
 * 狗桩：证明加物种只补数据和配置。
 * T1-2 阶段验证注册、数据可读、古籍条目符合契约；T1-3 起由编排层的 mock 流水线对它跑完整条链路（见 tests/pipeline-*.test.ts）。
 */
describe("狗桩（species/_fixture-dog）", () => {
  const dog = getSpeciesPack("fixture-dog");

  it("在测试里被注册表发现，名称与猫不同", () => {
    expect(dog.name).toBe("犬");
    expect(dog.id).not.toBe(getSpeciesPack("cat").id);
  });

  it("有古籍目录，条目通过 LoreEntry 契约（加载时补 species）", () => {
    expect(dog.parts.lore).toBe(true);
    const entries = dog.readJson<Record<string, unknown>[]>("lore/03-条目-测试书.json");
    expect(entries).toHaveLength(2);
    for (const e of entries) {
      const parsed = loreEntrySchema.parse({ ...e, species: dog.id });
      expect(parsed.book).toBe("测试书");
      expect(parsed.polarity).not.toBe("贬");
    }
  });

  it("狗桩的古籍能过 T5-1 的加载校验（字数与偏移一致、条件在词表里）", () => {
    const { index, report } = loadLoreFromDir({ species: dog.id, dir: dog.resolve("lore") });
    expect(index.entries.map((e) => e.id)).toEqual(["fixture-dog-001", "fixture-dog-002"]);
    expect(report.total).toBe(2);
  });

  it("词表里有 2 个特征，每条古籍的条件都在词表里", () => {
    const vocab = dog.readJson<Record<string, { values: string[] }>>("lore/04-特征词表.json");
    expect(Object.keys(vocab)).toHaveLength(2);
    const entries = dog.readJson<{ conditions: { feature: string; value: string }[] }[]>("lore/03-条目-测试书.json");
    for (const e of entries) {
      for (const c of e.conditions) expect(vocab[c.feature]?.values).toContain(c.value);
    }
  });

  it("狗桩的假古籍不在猫的数据里（两个物种的古籍互不串）", () => {
    const catLore = readFileSync(getSpeciesPack("cat").resolve("lore", "03-条目-猫苑.json"), "utf8");
    expect(catLore).not.toContain("fixture-dog-001");
  });
});
