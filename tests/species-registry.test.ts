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

  it("带 schema 的 readJson 只校验一次：同一个 schema、同一份文件拿到的是同一个对象，而且是深冻结的", () => {
    const cat = getSpeciesPack("cat");
    const first = cat.readJson("pack.json", packFileSchema);
    expect(cat.readJson("pack.json", packFileSchema)).toBe(first);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.lifespan)).toBe(true);
    expect(Object.isFrozen(first.lifeStages)).toBe(true);
    expect(Object.isFrozen(first.lifeStages[0])).toBe(true);
    // 谁想就地修改共用的结果，当场报错，而不是悄悄改到下一个请求
    expect(() => (first.lifeStages as unknown[]).push({})).toThrow(TypeError);
    expect(() => {
      (first as { name: string }).name = "改了";
    }).toThrow(TypeError);
    expect(cat.readJson("pack.json", packFileSchema).name).toBe("猫");
  });

  it("不同的 schema 各有各的结果；不带 schema 拿的还是原始 JSON，不受冻结影响", () => {
    const cat = getSpeciesPack("cat");
    const loose = z.looseObject({ id: z.string() });
    expect(cat.readJson("pack.json", loose)).not.toBe(cat.readJson("pack.json", packFileSchema));
    expect(cat.readJson("pack.json", loose)).toBe(cat.readJson("pack.json", loose));
    const raw = cat.readJson<{ lifeStages: unknown[] }>("pack.json");
    expect(raw).toBe(cat.readJson("pack.json"));
    expect(Object.isFrozen(raw)).toBe(false);
  });

  it("校验失败不缓存：每次都照样抛", () => {
    const cat = getSpeciesPack("cat");
    const bad = z.strictObject({ nope: z.string() });
    expect(() => cat.readJson("pack.json", bad)).toThrow();
    expect(() => cat.readJson("pack.json", bad)).toThrow();
  });

  it("hasFile：按包缓存文件有没有", () => {
    const cat = getSpeciesPack("cat");
    expect(cat.hasFile("quiz.json")).toBe(true);
    expect(cat.hasFile("没有这个文件.json")).toBe(false);
    expect(() => cat.hasFile("../_fixture-dog/pack.json")).toThrow(/越出/);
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

  it("校验结果的缓存跟着注册表走：同一个目录改了文件、重建注册表，读到的是新内容", () => {
    const root = makeRoot({ alpha: pack("alpha") });
    const schema = z.strictObject({ greeting: z.string() });
    const write = (greeting: string) => writeFileSync(path.join(root, "alpha", "hello.json"), JSON.stringify({ greeting }));
    write("你好");
    const before = createSpeciesRegistry({ dir: root }).require("alpha");
    expect(before.readJson("hello.json", schema).greeting).toBe("你好");
    write("再见");
    // 旧注册表里的包按设计不重读文件（与原始 JSON 的缓存一致）；新的注册表是干净的
    expect(before.readJson("hello.json", schema).greeting).toBe("你好");
    const after = createSpeciesRegistry({ dir: root }).require("alpha");
    expect(after.readJson("hello.json", schema).greeting).toBe("再见");
    expect(after.readJson("hello.json", schema)).not.toBe(before.readJson("hello.json", schema));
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
