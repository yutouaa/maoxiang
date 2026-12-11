import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  LoreLoadError,
  buildLore,
  clearLoreCache,
  featureValueKey,
  filterReasons,
  formatLoreReport,
  loadLore,
  loadLoreFromDir,
  parseChecksums,
  readLoreConfig,
  resolveLoreDir,
  resolveSpeciesDir,
  verifyLoreChecksums,
} from "../../lib/lore";
import { LORE_DIR, ROOT, SPECIES, makeEntry, readAllRawEntries, readSchema } from "./helpers";

const OFF = { showUndecided: false };
const ON = { showUndecided: true };

afterEach(() => clearLoreCache());

describe("加载真实古籍数据", () => {
  const { index, report } = loadLore(SPECIES, { root: ROOT, config: OFF });

  it("两部书的条数：猫苑 109、猫乘 27", () => {
    expect(report.files).toEqual([
      { name: "03-条目-猫乘.json", entries: 27 },
      { name: "03-条目-猫苑.json", entries: 109 },
    ]);
    expect(report.total).toBe(136);
    expect(report.byBook["猫苑"].total).toBe(109);
    expect(report.byBook["猫乘"].total).toBe(27);
  });

  it("可展示 103 条：猫苑 83、猫乘 20；过滤 33 条（贬 26、隐藏 7，无重叠）", () => {
    expect(report.displayable).toBe(103);
    expect(index.entries).toHaveLength(103);
    expect(report.byBook["猫苑"].displayable).toBe(83);
    expect(report.byBook["猫乘"].displayable).toBe(20);
    expect(report.filtered.total).toBe(33);
    expect(report.filtered.byReason).toEqual({
      site_hidden: 7,
      polarity_negative: 26,
      polarity_undecided: 0,
    });
    expect(report.filtered.multiReason).toBe(0);
  });

  it("每条的 quote 非空，且按所在目录补了 species", () => {
    for (const e of index.entries) {
      expect(e.quote.trim().length).toBeGreaterThan(0);
      expect(e.species).toBe(SPECIES);
    }
  });

  it("被过滤的条目不进任何索引", () => {
    const filtered = readAllRawEntries().filter((e) => e.site_hidden === true || e.polarity === "贬");
    expect(filtered).toHaveLength(33);
    const everyIndexed = new Set<string>([
      ...index.entries.map((e) => e.id),
      ...index.byId.keys(),
      ...[...index.byFeatureValue.values()].flat().map((e) => e.id),
      ...[...index.byFeature.values()].flat().map((e) => e.id),
    ]);
    for (const e of filtered) {
      expect(everyIndexed.has(e.id), e.id).toBe(false);
      expect(index.byId.get(e.id)).toBeUndefined();
    }
  });

  it("被过滤的条目也不出现在统计报告文本里（编号与引文都没有）", () => {
    const text = formatLoreReport(report) + JSON.stringify(report);
    for (const e of readAllRawEntries().filter((x) => x.site_hidden === true || x.polarity === "贬")) {
      expect(text).not.toContain(e.id);
      expect(text).not.toContain(e.quote);
    }
  });

  it("可展示集不含隐藏与贬义，也没有「无法判定」", () => {
    for (const e of index.entries) {
      expect(e.site_hidden).not.toBe(true);
      expect(e.polarity).not.toBe("贬");
      expect(e.polarity).not.toBe("无法判定");
    }
  });

  it("可展示条目的 quote 与数据文件逐字相同", () => {
    const raw = new Map(readAllRawEntries().map((e) => [e.id, e.quote]));
    for (const e of index.entries) expect(e.quote).toBe(raw.get(e.id));
  });

  it("条目是冻结的，quote 改不了", () => {
    const e = index.entries[0];
    expect(Object.isFrozen(e)).toBe(true);
    expect(() => {
      (e as { quote: string }).quote = "改了";
    }).toThrow();
  });

  it("按特征值与按编号取条目", () => {
    const white = index.byFeatureValue.get(featureValueKey("毛色", "纯白"));
    expect(white?.map((e) => e.id)).toContain("maocheng-minghao-001");
    expect(index.byId.get("maoyuan-maose-059")?.entry_name).toBe("乌云盖雪");
    expect(index.byFeature.get("毛色")?.length).toBeGreaterThan(10);
  });

  it("统计：来源层级与 polarity 分布各栏之和等于总数", () => {
    const sum = (t: Record<string, { total: number; displayable: number }>, k: "total" | "displayable") =>
      Object.values(t).reduce((a, v) => a + v[k], 0);
    for (const t of [report.bySourceLayer, report.byPolarity, report.byBook]) {
      expect(sum(t, "total")).toBe(136);
      expect(sum(t, "displayable")).toBe(103);
    }
    expect(report.byPolarity["贬"]).toEqual({ total: 26, displayable: 0 });
  });

  it("数据文件校验和不变（SHA256SUMS 为基线）", () => {
    expect(verifyLoreChecksums(LORE_DIR)).toEqual([]);
  });

  it("同一进程内加载结果被缓存", () => {
    expect(loadLore(SPECIES, { root: ROOT, config: OFF })).toBe(loadLore(SPECIES, { root: ROOT, config: OFF }));
  });
});

describe("展示规则", () => {
  it("filterReasons：隐藏、贬、无法判定各有原因，其余可展示", () => {
    expect(filterReasons({ polarity: "褒" }, OFF)).toEqual([]);
    expect(filterReasons({ polarity: "中性", site_hidden: false }, OFF)).toEqual([]);
    expect(filterReasons({ polarity: "褒", site_hidden: true }, OFF)).toEqual(["site_hidden"]);
    expect(filterReasons({ polarity: "贬" }, OFF)).toEqual(["polarity_negative"]);
    expect(filterReasons({ polarity: "无法判定" }, OFF)).toEqual(["polarity_undecided"]);
    expect(filterReasons({ polarity: "贬", site_hidden: true }, OFF)).toEqual([
      "site_hidden",
      "polarity_negative",
    ]);
  });

  it("LORE_SHOW_UNDECIDED 默认关，开了才展示「无法判定」；贬与隐藏不受影响", () => {
    expect(readLoreConfig({})).toEqual(OFF);
    expect(readLoreConfig({ LORE_SHOW_UNDECIDED: "0" })).toEqual(OFF);
    expect(readLoreConfig({ LORE_SHOW_UNDECIDED: "true" })).toEqual(ON);
    expect(readLoreConfig({ LORE_SHOW_UNDECIDED: "1" })).toEqual(ON);
    expect(filterReasons({ polarity: "无法判定" }, ON)).toEqual([]);
    expect(filterReasons({ polarity: "贬" }, ON)).toEqual(["polarity_negative"]);
  });

  it("含「无法判定」条目的数据：默认过滤，配置打开后进入展示集", () => {
    const files = [
      {
        name: "03-条目-测试.json",
        entries: [
          makeEntry({ id: "t-1", polarity: "褒" }),
          makeEntry({ id: "t-2", polarity: "无法判定", quote: "引文乙" }),
          makeEntry({ id: "t-3", polarity: "贬", quote: "引文丙" }),
          makeEntry({ id: "t-4", polarity: "褒", site_hidden: true, quote: "引文丁" }),
        ],
      },
    ];
    const off = buildLore({ species: "x", files, schema: readSchema(), config: OFF });
    expect(off.index.entries.map((e) => e.id)).toEqual(["t-1"]);
    expect(off.report.filtered.byReason).toEqual({
      site_hidden: 1,
      polarity_negative: 1,
      polarity_undecided: 1,
    });
    const on = buildLore({ species: "x", files, schema: readSchema(), config: ON });
    expect(on.index.entries.map((e) => e.id)).toEqual(["t-1", "t-2"]);
  });
});

describe("数据有问题时整体失败，不悄悄丢条目", () => {
  const build = (entries: unknown[], vocab?: Record<string, never>) =>
    buildLore({
      species: "x",
      files: [{ name: "03-条目-测试.json", entries }],
      schema: readSchema(),
      vocab,
      config: OFF,
    });

  it("缺必填字段", () => {
    const bad = { ...makeEntry() } as Record<string, unknown>;
    delete bad.quote;
    expect(() => build([bad])).toThrow(LoreLoadError);
  });

  it("枚举值非法", () => {
    expect(() => build([makeEntry({ polarity: "大吉" as never })])).toThrow(/schema/);
  });

  it("quote 为空", () => {
    expect(() => build([makeEntry({ quote: "  ", char_end: 2 })])).toThrow(/quote 为空/);
  });

  it("编号重复", () => {
    expect(() => build([makeEntry(), makeEntry()])).toThrow(/重复/);
  });

  it("related_ids 指向不存在的条目", () => {
    expect(() => build([makeEntry({ related_ids: ["nope"] })])).toThrow(/nope/);
  });

  it("起止位置与 quote 字数不符", () => {
    expect(() => build([makeEntry({ char_end: 99 })])).toThrow(/字数不符/);
  });

  it("条件的特征或取值不在词表里", () => {
    const vocab = { 毛色: { values: ["纯白"], photo_observable: "是" } } as never;
    expect(() => build([makeEntry({ conditions: [{ feature: "鼻", value: "钩" }] })], vocab)).toThrow(
      /不在词表/,
    );
    expect(() => build([makeEntry({ conditions: [{ feature: "毛色", value: "纯红" }] })], vocab)).toThrow(
      /不在词表/,
    );
    expect(() => build([makeEntry({ conditions: [{ feature: "毛色", value: "纯白" }] })], vocab)).not.toThrow();
  });

  it("错误信息是中文，并列出全部问题", () => {
    try {
      build([makeEntry({ char_end: 99 }), makeEntry({ id: "t-2", quote: " ", char_end: 1 })]);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(LoreLoadError);
      expect((err as LoreLoadError).problems.length).toBeGreaterThanOrEqual(2);
      expect((err as Error).message).toContain("古籍数据校验失败");
    }
  });
});

describe("目录与物种编号", () => {
  const tmp: string[] = [];
  afterEach(() => {
    for (const d of tmp.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("目录不存在：返回空索引，解读退化成只有推演", () => {
    const { index, report } = loadLoreFromDir({ species: "x", dir: path.join(tmpdir(), "no-such-lore-dir") });
    expect(index.entries).toHaveLength(0);
    expect(index.byId.size).toBe(0);
    expect(report.total).toBe(0);
  });

  it("有条目文件却缺 schema.json：报错", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lore-"));
    tmp.push(dir);
    writeFileSync(path.join(dir, "03-条目-测试.json"), "[]");
    expect(() => loadLoreFromDir({ species: "x", dir })).toThrow(/schema\.json/);
  });

  it("条目文件不是数组、或 JSON 损坏：报错", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lore-"));
    tmp.push(dir);
    writeFileSync(path.join(dir, "schema.json"), JSON.stringify(readSchema()));
    writeFileSync(path.join(dir, "03-条目-测试.json"), "{}");
    expect(() => loadLoreFromDir({ species: "x", dir })).toThrow(/应为条目数组/);
    writeFileSync(path.join(dir, "03-条目-测试.json"), "{坏");
    expect(() => loadLoreFromDir({ species: "x", dir })).toThrow(/解析失败/);
  });

  it("按目录加载自定义物种目录（最小假数据）", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lore-"));
    tmp.push(dir);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "schema.json"), JSON.stringify(readSchema()));
    writeFileSync(
      path.join(dir, "03-条目-测试.json"),
      JSON.stringify([makeEntry({ conditions: [{ feature: "甲", value: "乙" }] })]),
    );
    const { index } = loadLoreFromDir({ species: "_fixture", dir, config: OFF });
    expect(index.entries).toHaveLength(1);
    expect(index.entries[0].species).toBe("_fixture");
    expect(index.byFeatureValue.get(featureValueKey("甲", "乙"))).toHaveLength(1);
  });

  it("物种编号不合法（路径穿越）被拒绝", () => {
    for (const bad of ["../x", "a/b", "", "A", "a b"]) {
      expect(() => resolveLoreDir(bad, ROOT), bad).toThrow(LoreLoadError);
    }
    expect(resolveLoreDir("_fixture-dog", ROOT)).toContain("_fixture-dog");
  });
});

describe("物种目录解析（含带下划线前缀的测试桩目录）", () => {
  const tmp: string[] = [];
  afterEach(() => {
    for (const d of tmp.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  function makeRoot(...dirs: string[]): string {
    const root = mkdtempSync(path.join(tmpdir(), "species-"));
    tmp.push(root);
    for (const d of dirs) mkdirSync(path.join(root, "species", d, "lore"), { recursive: true });
    return root;
  }

  it("物种编号不带下划线时，也能找到 _<id> 目录", () => {
    const root = makeRoot("_stub");
    expect(resolveSpeciesDir("stub", root)).toBe(path.join(root, "species", "_stub"));
    expect(resolveLoreDir("stub", root)).toBe(path.join(root, "species", "_stub", "lore"));
  });

  it("两种目录都有时以不带下划线的为准", () => {
    const root = makeRoot("_stub", "stub");
    expect(resolveSpeciesDir("stub", root)).toBe(path.join(root, "species", "stub"));
  });

  it("都没有时回到 <id>，目录不存在，加载得到空索引而不是报错", () => {
    const root = makeRoot();
    expect(resolveSpeciesDir("stub", root)).toBe(path.join(root, "species", "stub"));
    const { index } = loadLore("stub", { root, config: OFF });
    expect(index.entries).toHaveLength(0);
  });

  it("测试桩物种从带前缀的目录加载（有 schema 没有条目也是空索引）", () => {
    const root = makeRoot("_stub");
    writeFileSync(path.join(root, "species", "_stub", "lore", "schema.json"), "{}");
    const { index } = loadLore("stub", { root, config: OFF });
    expect(index.entries).toHaveLength(0);
  });
});

describe("校验和文件", () => {
  it("解析 sha256sum 格式，兼容 CRLF", () => {
    const h = "a".repeat(64);
    const m = parseChecksums(`${h}  a.json\r\n${h.toUpperCase()} *b.json\r\n\r\n`);
    expect(m.get("a.json")).toBe(h);
    expect(m.get("b.json")).toBe(h);
  });

  it("文件被改动时能发现", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lore-"));
    try {
      writeFileSync(path.join(dir, "d.json"), "[]");
      writeFileSync(path.join(dir, "SHA256SUMS"), `${"0".repeat(64)}  d.json\n${"1".repeat(64)}  gone.json\n`);
      const bad = verifyLoreChecksums(dir);
      expect(bad.map((b) => b.file).sort()).toEqual(["d.json", "gone.json"]);
      expect(bad.find((b) => b.file === "gone.json")?.actual).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
