import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  FeatureVocabulary,
  LoreLoadError,
  buildMatchModel,
  clearLoreCache,
  clearMatcherCache,
  loadLore,
  loadLoreMatcher,
  matchLore,
  normalizeObserved,
  parseFeatureSpec,
  parseLoreMap,
  type LoreHitDetail,
  type LoreMap,
  type LoadedLoreMatcher,
  type ObservedFeature,
} from "../../lib/lore";
import { ROOT, SPECIES, readAllRawEntries } from "./helpers";

const OFF = { showUndecided: false };
const catDir = path.join(ROOT, "species", SPECIES);
const readJson = (f: string) => JSON.parse(readFileSync(path.join(catDir, f), "utf8"));

let matcher: LoadedLoreMatcher;
beforeAll(() => {
  clearLoreCache();
  clearMatcherCache();
  matcher = loadLoreMatcher(SPECIES, { root: ROOT, config: OFF });
});

const obs = (...pairs: [string, string][]): ObservedFeature[] =>
  pairs.map(([feature, value]) => ({ feature, value, confidence: 0.9, source: "model" as const }));
const ids = (hits: LoreHitDetail[]) => hits.map((h) => h.entryId);

describe("特征词表与映射表的一致性", () => {
  it("features.json 与 lore-map.json 通过校验，且映射表覆盖全部可展示条目的条件", () => {
    // buildMatchModel 在映射缺项、原子不存在时整体报错；能建出来就说明没有缺项。
    expect(matcher.model.entries.length + matcher.model.unmatchable.length).toBe(103);
  });

  it("映射表里的条目编号都真实存在于数据文件（防手误）", () => {
    const all = new Set(readAllRawEntries().map((e) => e.id));
    const map = readJson("rules/lore-map.json") as LoreMap;
    for (const id of [...Object.keys(map.exclude), ...Object.keys(map.overrides), ...Object.keys(map.derive)]) {
      expect(all.has(id), id).toBe(true);
    }
  });

  it("缺一个映射就整体失败，并指出是哪条", () => {
    const map = structuredClone(readJson("rules/lore-map.json")) as LoreMap;
    delete map.values["头面形"]["圆"];
    expect(() => buildMatchModel(loadLore(SPECIES, { root: ROOT, config: OFF }).index, matcher.vocab, map)).toThrow(
      /头面形=圆.*没有映射/,
    );
  });

  it("映射引用了词表里没有的原子：报错", () => {
    const map = structuredClone(readJson("rules/lore-map.json")) as LoreMap;
    map.values["头面形"]["圆"] = ["方"];
    expect(() => buildMatchModel(loadLore(SPECIES, { root: ROOT, config: OFF }).index, matcher.vocab, map)).toThrow(
      LoreLoadError,
    );
  });

  it("词表校验：别名冲突、取值与「其他」重名、重复特征都会报错", () => {
    const base = readJson("features.json");
    const clash = structuredClone(base);
    clash.features[0].atoms[1].aliases.push("黄"); // 「黄」已是纯黄的别名
    expect(() => parseFeatureSpec(clash)).toThrow(/同时是/);
    const residual = structuredClone(base);
    residual.features[0].atoms[0].id = "其他";
    expect(() => parseFeatureSpec(residual)).toThrow(/不能叫/);
    const dup = structuredClone(base);
    dup.features.push(dup.features[0]);
    expect(() => parseFeatureSpec(dup)).toThrow(/重复/);
    expect(() => parseFeatureSpec({ schemaVersion: 1 })).toThrow(LoreLoadError);
  });

  it("映射表校验：结构不对会报错", () => {
    expect(() => parseLoreMap({ schemaVersion: 1 })).toThrow(LoreLoadError);
  });

  it("每个可匹配的条目都能被命中：条件全可验证时构造出的观察必为强命中，含看不出的部分时为弱命中", () => {
    const minRatio = matcher.model.config.minWeakRatio;
    const unreachable: string[] = [];
    for (const em of matcher.model.entries) {
      const verifiable = em.groups.filter((g) => g.verifiable);
      const observed: ObservedFeature[] = verifiable.map((g) => ({
        feature: g.feature,
        value: [...g.atoms][0],
        source: "user" as const,
      }));
      const hits = matcher.match(observed, { max: 200, maxWeak: 200 });
      const hit = hits.find((h) => h.entryId === em.entry.id);
      const allClean = em.groups.every((g) => g.verifiable && !g.partial);
      const reachable = allClean || verifiable.length / em.groups.length >= minRatio;
      if (!reachable) {
        unreachable.push(em.entry.id);
        expect(hit, em.entry.id).toBeUndefined();
        continue;
      }
      // 同一说法只留一条：被去重时，它的关联条目一定在结果里。
      const deduped = hits.some(
        (h) =>
          (em.entry.related_ids ?? []).includes(h.entryId) ||
          (matcher.model.index.byId.get(h.entryId)?.related_ids ?? []).includes(em.entry.id),
      );
      expect(hit !== undefined || deduped, em.entry.id).toBe(true);
      if (hit) expect(hit.strength, em.entry.id).toBe(allClean ? "full" : "partial");
    }
    // 只有「描述性段落」（大部分条件照片看不出）才够不着，数量要少。
    expect(unreachable.sort()).toEqual(["maocheng-xingti-002"]);
  });

  it("词表里每个可自动抽取的原子，都至少是某条可匹配条目的取值（没有死词）", () => {
    const used = new Map<string, Set<string>>();
    for (const em of matcher.model.entries) {
      for (const g of em.groups) {
        const set = used.get(g.feature) ?? new Set<string>();
        for (const a of g.atoms) set.add(a);
        used.set(g.feature, set);
      }
    }
    for (const { feature, atoms } of matcher.vocab.extractable()) {
      for (const a of atoms) expect(used.get(feature.id)?.has(a.id), `${feature.id}=${a.id}`).toBe(true);
    }
  });
});

describe("匹配规则", () => {
  it("没有条文覆盖的特征不产生命中：词表外的特征、照片确认不了的特征", () => {
    expect(matcher.match(obs(["瞳孔", "圆"], ["性别", "雄"], ["声", "喊"], ["尾色", "绿"]))).toEqual([]);
    expect(matcher.match([])).toEqual([]);
  });

  it("命中的条文，引文与数据逐字相同；不含隐藏与贬义条目", () => {
    const raw = new Map(readAllRawEntries().map((e) => [e.id, e]));
    const probes = [
      obs(["毛色", "纯白"], ["尾色", "黑"], ["额纹", "一团黑"]),
      obs(["毛色", "三色"], ["眼色", "异色"]),
      obs(["背色", "黑"], ["肚腿蹄爪色", "白"]),
      obs(["头面形", "长"], ["耳", "大"], ["尾", "长"], ["足", "长"]),
      obs(["毛色", "纯黑"], ["四蹄色", "白"], ["斑纹", "虎纹"]),
    ];
    for (const p of probes) {
      for (const h of matcher.match(p, { max: 50, maxWeak: 50 })) {
        const e = raw.get(h.entryId)!;
        expect(h.quote).toBe(e.quote);
        expect(e.site_hidden).not.toBe(true);
        expect(e.polarity).not.toBe("贬");
        expect(h.citation).toEqual({ book: e.book, layer: e.source_layer, marker: e.source_marker ?? null });
        expect(h.polarity).toBe(e.polarity);
      }
    }
  });

  it("随机观察 500 组：命中的编号全部在可展示集里（被过滤的条目任何情况下都不会出现）", () => {
    let seed = 20261210;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    const features = matcher.vocab.spec.features;
    const filtered = new Set(
      readAllRawEntries()
        .filter((e) => e.site_hidden === true || e.polarity === "贬")
        .map((e) => e.id),
    );
    for (let i = 0; i < 500; i++) {
      const o: ObservedFeature[] = [];
      for (const f of features) {
        if (rnd() < 0.35) o.push({ feature: f.id, value: f.atoms[Math.floor(rnd() * f.atoms.length)].id, source: "user" });
      }
      for (const h of matcher.match(o, { max: 100, maxWeak: 100 })) {
        expect(filtered.has(h.entryId), h.entryId).toBe(false);
        expect(matcher.model.index.byId.has(h.entryId)).toBe(true);
      }
    }
  });

  it("强命中：全部条件满足；弱命中：必有没能确认的条件，且已观察到的条件没有一条相反", () => {
    const hits = matcher.match(obs(["毛色", "纯白"], ["尾色", "黑"]), { max: 50, maxWeak: 50 });
    for (const h of hits) {
      if (h.strength === "full") expect(h.unmatched).toEqual([]);
      else expect(h.unmatched.length).toBeGreaterThan(0);
    }
    const snow = hits.find((h) => h.entryId === "maoyuan-maose-061");
    expect(snow?.strength).toBe("full");
    expect(snow?.matched).toEqual([
      { feature: "毛色", value: "纯白" },
      { feature: "尾色", value: "黑" },
    ]);
  });

  it("只满足一部分、其余没观察到：弱命中，并列出没确认的条件；不能当作已具备雅号", () => {
    const hit = matcher.match(obs(["毛色", "纯白"]), { max: 50, maxWeak: 50 }).find((h) => h.entryId === "maoyuan-maose-061");
    expect(hit?.strength).toBe("partial");
    expect(hit?.entryName).toBe("雪里拖枪");
    expect(hit?.unmatched).toEqual([{ feature: "尾色", value: "黑", reason: "unobserved" }]);
  });

  it("已观察到的特征与条件相反：整条排除", () => {
    // 纯白猫，四蹄色也是白：踏雪寻梅要求身子不是白的，不能命中
    expect(ids(matcher.match(obs(["毛色", "纯白"], ["四蹄色", "白"]), { max: 50, maxWeak: 50 }))).not.toContain("maoyuan-maose-060");
    expect(ids(matcher.match(obs(["毛色", "纯黑"], ["四蹄色", "白"]), { max: 50 }))).toContain("maoyuan-maose-060");
    // 白猫尾巴是白的：雪里拖枪（尾独黑）不能命中，哪怕毛色相合
    expect(ids(matcher.match(obs(["毛色", "纯白"], ["尾色", "白"]), { max: 50, maxWeak: 50 }))).not.toContain("maoyuan-maose-061");
    // 其他：已观察、但不在列出的取值里，也算相反
    expect(ids(matcher.match(obs(["毛色", "纯白"], ["尾色", "其他"]), { max: 50, maxWeak: 50 }))).not.toContain("maoyuan-maose-061");
  });

  it("「忌」的条件不被当作成立的条件：鼻带钩的猫不会命中「鼻贵平直」", () => {
    expect(ids(matcher.match(obs(["鼻", "钩"]), { max: 50, maxWeak: 50 }))).not.toContain("maoyuan-xingxiang-014");
    const flat = matcher.match(obs(["鼻", "平直"]), { max: 50, maxWeak: 50 }).find((h) => h.entryId === "maoyuan-xingxiang-014");
    expect(flat?.strength).toBe("partial"); // 「干」看不出来，只能部分满足
    expect(flat?.unmatched[0]).toMatchObject({ feature: "鼻", reason: "partial" });
  });

  it("古籍写法比原子更严（含看不出的部分）：满足可见部分，只算弱命中", () => {
    const hit = matcher.match(obs(["尾", "长"]), { max: 50, maxWeak: 50 }).find((h) => h.entryId === "maoyuan-xingxiang-030");
    expect(hit?.strength).toBe("partial");
  });

  it("派生特征：乌云盖雪强命中后推出「花色雅号」，再命中「驳色以乌云盖雪为上」", () => {
    const hits = matcher.match(obs(["背色", "黑"], ["肚腿蹄爪色", "白"]), { max: 50 });
    expect(ids(hits)).toContain("maoyuan-maose-059");
    const rank = hits.find((h) => h.entryId === "maoyuan-maose-048");
    expect(rank?.strength).toBe("full");
    expect(rank?.matched).toEqual([{ feature: "花色雅号", value: "乌云盖雪" }]);
    // 只弱命中时不推派生
    expect(ids(matcher.match(obs(["背色", "黑"]), { max: 50, maxWeak: 50 }))).not.toContain("maoyuan-maose-048");
  });

  it("别名归一：金丝 = 纯黄；认不出的值与词表外的特征被忽略，不会冒充「其他」", () => {
    expect(matcher.match(obs(["毛色", "金丝"]))).toEqual(matcher.match(obs(["毛色", "纯黄"])));
    const n = normalizeObserved(matcher.vocab, obs(["毛色", "金丝"], ["毛色", "红绿相间"], ["胡扯", "x"]), 0.5);
    expect([...(n.values.get("毛色") ?? [])]).toEqual(["纯黄"]);
    expect(n.ignored.map((i) => i.reason)).toEqual(["unknown_value", "unknown_feature"]);
    expect(matcher.match(obs(["毛色", "红绿相间"]))).toEqual([]);
  });

  it("置信度：模型给的低于阈值当作没观察到，用户手选的不受限", () => {
    const low = [{ feature: "毛色", value: "纯白", confidence: 0.2, source: "model" as const }];
    expect(matcher.match(low)).toEqual([]);
    expect(matcher.match([{ ...low[0], source: "user" as const }]).length).toBeGreaterThan(0);
    expect(matcher.match(low, { minConfidence: 0.1 }).length).toBeGreaterThan(0);
  });

  it("条数上限与弱命中上限；结果顺序稳定", () => {
    const o = obs(["毛色", "纯白"], ["四蹄色", "白"], ["耳", "小"], ["头面形", "圆"]);
    const all = matcher.match(o, { max: 100, maxWeak: 100 });
    expect(all.length).toBeGreaterThan(6);
    const capped = matcher.match(o);
    expect(capped.length).toBeLessThanOrEqual(6);
    expect(capped.filter((h) => h.strength === "partial").length).toBeLessThanOrEqual(2);
    expect(matcher.match(o, { max: 3 })).toHaveLength(3);
    expect(ids(matcher.match(o))).toEqual(ids(matcher.match(o)));
    // 强命中排在弱命中前面
    const firstWeak = capped.findIndex((h) => h.strength === "partial");
    if (firstWeak >= 0) expect(capped.slice(firstWeak).every((h) => h.strength === "partial")).toBe(true);
  });

  it("上限内优先覆盖不同的特征：毛色条文很多时，眼色与脸形的条文也能进来", () => {
    const hits = matcher.match(obs(["毛色", "纯黄"], ["眼色", "金"], ["头面形", "圆"]));
    const features = new Set(hits.flatMap((h) => h.matched.map((m) => m.feature)));
    expect(features).toEqual(new Set(["毛色", "眼色", "头面形"]));
  });

  it("有雅号的排在没有雅号的前面（同为强命中时）", () => {
    const hits = matcher.match(obs(["毛色", "纯黄"]), { max: 50 }).filter((h) => h.strength === "full");
    const firstNameless = hits.findIndex((h) => h.entryName === null);
    const lastNamed = hits.map((h) => h.entryName !== null).lastIndexOf(true);
    expect(lastNamed).toBeLessThan(firstNameless);
    // 条件更窄的更具体：「金丝」（只指纯黄）排在「四时好」（任何纯色）前面
    expect(ids(hits).indexOf("maoyuan-maose-049")).toBeLessThan(ids(hits).indexOf("maoyuan-maose-052"));
  });

  it("口诀版与按语版互相指向的，只留一条", () => {
    const hits = matcher.match(obs(["足", "三足"]), { max: 50, maxWeak: 50 });
    const pairs = hits.filter((h) => ["maocheng-zhonglei-002", "maoyuan-zhonglei-001", "maoyuan-zhonglei-002"].includes(h.entryId));
    const linked = pairs.filter((h) => h.entryId.startsWith("maoyuan-zhonglei-00"));
    expect(linked.length).toBeLessThanOrEqual(1);
  });

  it("配置：LORE_SHOW_UNDECIDED 不影响匹配结果（当前数据没有无法判定）", () => {
    const on = loadLoreMatcher(SPECIES, { root: ROOT, config: { showUndecided: true } });
    expect(ids(on.match(obs(["毛色", "纯白"])))).toEqual(ids(matcher.match(obs(["毛色", "纯白"]))));
  });

  it("无古籍的物种目录：匹配器永远没有命中", () => {
    const empty = new FeatureVocabulary({ schemaVersion: 1, residual: "其他", features: [] });
    const model = buildMatchModel(
      { species: "x", entries: [], byId: new Map(), byFeatureValue: new Map(), byFeature: new Map(), books: [] },
      empty,
      readJson("rules/lore-map.json"),
    );
    expect(matchLore(model, obs(["毛色", "纯白"]))).toEqual([]);
  });
});

describe("场景快照", () => {
  const scenarios: [string, ObservedFeature[], string[]][] = [
    ["纯白猫，尾巴全黑", obs(["毛色", "纯白"], ["尾色", "黑"]), ["maoyuan-maose-061", "maoyuan-maose-053", "maocheng-minghao-001", "maoyuan-maose-052", "maocheng-xingti-012", "maoyuan-maose-047"]],
    ["三色猫，一金一银", obs(["毛色", "三色"], ["眼色", "异色"]), ["maoyuan-maose-058", "maoyuan-zhonglei-008", "maoyuan-maose-048", "maocheng-xingti-019"]],
  ];
  for (const [name, o, expected] of scenarios) {
    it(name, () => {
      expect(ids(matcher.match(o))).toEqual(expected);
    });
  }
});
