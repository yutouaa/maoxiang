import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  UnknownSpeciesError,
  createSpeciesRegistry,
  getSpeciesPack,
  isKnownSpecies,
  listSpecies,
  packFileSchema,
  tryGetSpeciesPack,
} from "@/lib/species";

const realDir = path.join(process.cwd(), "species");

describe("物种注册表（真实 species 目录）", () => {
  it("默认注册表在测试里能看到猫和狗桩", () => {
    expect(listSpecies().map((s) => s.id)).toEqual(["cat", "fixture-dog"]);
    expect(isKnownSpecies("cat")).toBe(true);
    expect(isKnownSpecies("fish")).toBe(false);
  });

  it("生产口径（不含测试桩）只有猫", () => {
    const prod = createSpeciesRegistry({ dir: realDir, includeFixtures: false });
    expect(prod.list().map((s) => s.id)).toEqual(["cat"]);
    expect(prod.get("fixture-dog")).toBeUndefined();
    expect(() => prod.require("fixture-dog")).toThrow(UnknownSpeciesError);
  });

  it("未知物种抛 UnknownSpeciesError，code 为 unknown_species", () => {
    try {
      getSpeciesPack("nope");
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(UnknownSpeciesError);
      expect((e as UnknownSpeciesError).code).toBe("unknown_species");
    }
    expect(tryGetSpeciesPack("nope")).toBeUndefined();
  });

  it("猫物种包：名称、寿命、年龄阶段、各部分是否存在", () => {
    const cat = getSpeciesPack("cat");
    expect(cat.name).toBe("猫");
    expect(cat.lifespan).toEqual({ minYears: 12, maxYears: 20 });
    expect(cat.parts.lore).toBe(true);
    expect(cat.parts.vision).toBe(true); // T4-3 起补齐 species/cat/vision.json
    expect(cat.lifeStageForMonths(3).key).toBe("kitten");
    expect(cat.lifeStageForMonths(12).key).toBe("young");
    expect(cat.lifeStageForMonths(83).key).toBe("young");
    expect(cat.lifeStageForMonths(84).key).toBe("mature");
    expect(cat.lifeStageForMonths(500).key).toBe("senior");
  });

  it("readJson 读取并缓存物种目录内的 JSON，可选 schema 校验", () => {
    const cat = getSpeciesPack("cat");
    expect(cat.readJson("pack.json")).toMatchObject({ id: "cat" });
    expect(cat.readJson("pack.json", packFileSchema).petTerm).toBe("猫咪");
    expect(() => cat.readJson("pack.json", z.strictObject({ nope: z.string() }))).toThrow();
    expect(() => cat.readJson("不存在.json")).toThrow();
  });

  it("resolve 拒绝跳出物种目录", () => {
    const cat = getSpeciesPack("cat");
    expect(cat.resolve("lore", "schema.json")).toBe(path.join(cat.dir, "lore", "schema.json"));
    expect(() => cat.resolve("..", "_fixture-dog", "pack.json")).toThrow(/越出/);
    expect(() => cat.resolve("/etc/passwd")).toThrow(/越出/);
  });
});

describe("物种注册表（临时目录：加物种只补数据）", () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  function makeRoot(packs: Record<string, unknown>): string {
    const root = mkdtempSync(path.join(os.tmpdir(), "species-"));
    dirs.push(root);
    for (const [dir, pack] of Object.entries(packs)) {
      mkdirSync(path.join(root, dir), { recursive: true });
      writeFileSync(path.join(root, dir, "pack.json"), JSON.stringify(pack));
    }
    return root;
  }
  const pack = (id: string, extra: Record<string, unknown> = {}) => ({
    schemaVersion: 1,
    id,
    enabled: true,
    name: "测试",
    petTerm: "测试宠",
    lifespan: { minYears: 5, maxYears: 10 },
    lifeStages: [{ key: "a", label: "甲", fromMonths: 0 }],
    ...extra,
  });

  it("新增一个目录就多一个物种，不需要改任何代码", () => {
    const root = makeRoot({ alpha: pack("alpha"), beta: pack("beta") });
    expect(createSpeciesRegistry({ dir: root }).list().map((s) => s.id)).toEqual(["alpha", "beta"]);
  });

  it("enabled 为 false 的物种视为不存在；没有 pack.json 的目录被忽略", () => {
    const root = makeRoot({ alpha: pack("alpha"), off: pack("off", { enabled: false }) });
    mkdirSync(path.join(root, "empty"));
    const reg = createSpeciesRegistry({ dir: root });
    expect(reg.list().map((s) => s.id)).toEqual(["alpha"]);
    expect(reg.get("off")).toBeUndefined();
  });

  it("pack.json 不合法或 id 与目录名不一致时启动即报错", () => {
    expect(() => createSpeciesRegistry({ dir: makeRoot({ alpha: pack("beta") }) })).toThrow(/不一致/);
    expect(() => createSpeciesRegistry({ dir: makeRoot({ alpha: { ...pack("alpha"), lifeStages: [] } }) })).toThrow(/不合法/);
    expect(() => createSpeciesRegistry({ dir: makeRoot({ alpha: pack("alpha", { lifespan: { minYears: 9, maxYears: 3 } }) }) })).toThrow(
      /寿命区间/,
    );
    expect(() =>
      createSpeciesRegistry({
        dir: makeRoot({
          alpha: pack("alpha", {
            lifeStages: [
              { key: "a", label: "甲", fromMonths: 0 },
              { key: "b", label: "乙", fromMonths: 0 },
            ],
          }),
        }),
      }),
    ).toThrow(/严格递增/);
  });

  it("以 _ 开头的目录是测试桩：默认不加载，目录名必须是 _ 加 id", () => {
    const root = makeRoot({ _stub: pack("stub"), alpha: pack("alpha") });
    expect(createSpeciesRegistry({ dir: root, includeFixtures: false }).list().map((s) => s.id)).toEqual(["alpha"]);
    expect(createSpeciesRegistry({ dir: root, includeFixtures: true }).list().map((s) => s.id)).toEqual(["alpha", "stub"]);
    const bad = makeRoot({ _wrong: pack("stub") });
    expect(() => createSpeciesRegistry({ dir: bad, includeFixtures: true })).toThrow(/不一致/);
  });
});
