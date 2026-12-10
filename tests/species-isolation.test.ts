import { describe, expect, it } from "vitest";
import { checkSpeciesIsolation } from "../scripts/lib/species-isolation.mjs";

describe("物种隔离检查：加狗只补数据和配置", () => {
  it("只改 species/dog 通过", () => {
    expect(checkSpeciesIsolation(["species/dog/pack.json", "species/dog/lore/03-条目-x.json", "docs/dog.md"])).toEqual([]);
  });
  it("改 species/dog 同时改 lib、app、components 不通过", () => {
    const problems: string[] = checkSpeciesIsolation(["species/dog/pack.json", "lib/chart/a.ts", "app/x/page.tsx", "components/a.tsx"]);
    expect(problems).toHaveLength(3);
    expect(problems[0]).toContain("lib/chart/a.ts");
  });
  it("没碰 species/dog 时不限制别的改动", () => {
    expect(checkSpeciesIsolation(["lib/chart/a.ts", "species/cat/copy.json"])).toEqual([]);
  });
});
