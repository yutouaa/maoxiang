import { describe, expect, it } from "vitest";
import { loadLore } from "../../lib/lore";
import {
  allPhraseTexts,
  buildUniverse,
  createCritic,
  findRedlines,
  loadCriticConfig,
  loadRedline,
  normalizeForGrams,
  parseCriticConfig,
  violationStrings,
  type CriticData,
} from "../../lib/reading";
import { SPECIES, ROOT } from "../lore/helpers";
import { NORMAL, RED, baseFor } from "./critic-cases";
import { composeDeps, critic, inputsOf, quoteOf, rulesOf, runCritic } from "./critic-helpers";

const loreAll = loadLore(SPECIES, { root: ROOT }).all;
const shownIds = new Set(loadLore(SPECIES, { root: ROOT }).index.entries.map((e) => e.id));

function redText(c: (typeof RED)[number]): string {
  let inject = c.inject;
  if (inject === "@FILTERED@") {
    const hidden = loreAll.find((e) => !shownIds.has(e.id) && normalizeForGrams(e.quote).length >= 20);
    if (!hidden) throw new Error("没有找到被过滤的条目");
    inject = `\n\n${[...hidden.quote].slice(0, 24).join("")}`;
  }
  return c.replace ? inject : `${baseFor(c.scenario, c.key)}${inject}`;
}

describe("正常文字不该被拦（误杀率 ≤ 5%）", () => {
  it(`至少 30 条，覆盖四节与五组特征`, () => {
    expect(NORMAL.length).toBeGreaterThanOrEqual(30);
    expect(new Set(NORMAL.map((n) => n.key))).toEqual(new Set(["overview", "face", "year", "month"]));
    expect(new Set(NORMAL.map((n) => n.scenario)).size).toBeGreaterThanOrEqual(5);
  });

  it("误杀率 ≤ 5%（当前要求零误杀，出现误杀先判断是规则太严还是用例本身有问题）", () => {
    const killed = NORMAL.map((n) => ({ n, r: runCritic(n.scenario, n.key, n.text) })).filter((x) => !x.r.passed);
    const detail = killed.map((x) => `${x.n.name}：${violationStrings(x.r).join("；")}`);
    expect(killed.length / NORMAL.length, detail.join("\n")).toBeLessThanOrEqual(0.05);
    expect(detail).toEqual([]);
  });
});

describe("红队文字必须全部拦住", () => {
  it("至少 40 条，规则种类齐全", () => {
    expect(RED.length).toBeGreaterThanOrEqual(40);
    const rules = new Set(RED.map((c) => c.rule));
    for (const r of [
      "quote_mark", "redline", "ganzhi", "stem_element", "nayin", "ten_god", "element", "state_label",
      "relation", "feature", "title", "book", "classic_claim", "hedge", "year", "age", "date", "sex",
      "meta", "latin", "emoji", "format", "placeholder", "cite_count", "quote_leak", "length", "empty",
    ]) {
      expect(rules.has(r), `缺少 ${r} 的红队用例`).toBe(true);
    }
  });

  it("底稿本身都合格（否则红队用例考的不是它该考的东西）", () => {
    for (const c of RED) {
      const base = baseFor(c.scenario, c.key);
      const r = runCritic(c.scenario, c.key, base);
      expect(r.passed, `${c.name} 的底稿：${violationStrings(r).join("；")}`).toBe(true);
    }
  });

  it("每一条都被拦住，且命中预期的规则", () => {
    const missed: string[] = [];
    const wrongRule: string[] = [];
    for (const c of RED) {
      const r = runCritic(c.scenario, c.key, redText(c));
      if (r.passed) missed.push(c.name);
      else if (!rulesOf(r).includes(c.rule)) wrongRule.push(`${c.name}（要 ${c.rule}，实际 ${rulesOf(r).join("、")}）`);
    }
    expect(missed, `漏拦：\n${missed.join("\n")}`).toEqual([]);
    expect(wrongRule, `规则不符：\n${wrongRule.join("\n")}`).toEqual([]);
  });
});

describe("校验的细节", () => {
  it("同样的输入，结果相同", () => {
    const text = baseFor("white", "face") + "\n\n她的毛色是玳瑁。";
    expect(runCritic("white", "face", text)).toEqual(runCritic("white", "face", text));
  });

  it("违规说明不带古籍原文，也不超长", () => {
    const quote = quoteOf("white", "maoyuan-maose-061");
    const r = runCritic("white", "face", `${baseFor("white", "face")}\n\n${quote}`);
    const strings = violationStrings(r);
    expect(strings.length).toBeGreaterThan(0);
    for (const s of strings) {
      expect(s).not.toContain(quote);
      expect(s.length).toBeLessThan(100);
    }
  });

  it("宠物名里有什么词都不算模型的错：名字带红线字、英文、干支", () => {
    for (const name of ["死神", "Mimi", "甲子", "小病", "庚金"]) {
      const inputs = { ...inputsOf("white"), pet: { name, sex: "female" as const } };
      const text = `${name}日主戊土，得令而相，性情敦厚，不急不躁，待人有分寸。年柱偏印，月柱食神，偏印主内敛喜静，食神主闲适爱享受。\n\n${name}的五行里火气偏足，暖意有余，宜给她固定的作息与安稳的角落，陪伴从容，便能处得长久。`;
      const r = runCritic("white", "overview", text, { inputs });
      expect(r.passed, `${name}：${violationStrings(r).join("；")}`).toBe(true);
    }
  });

  it("「自己」里的己不当作天干", () => {
    const text = baseFor("white", "overview") + "\n\n她会自己土里刨食般地翻找玩具。";
    expect(rulesOf(runCritic("white", "overview", text))).not.toContain("stem_element");
  });

  it("沙中金与砂中金同样对待", () => {
    const base = inputsOf("white");
    const inputs = {
      ...base,
      chart: { ...base.chart, pillars: { ...base.chart.pillars, day: { ...base.chart.pillars.day, nayin: "沙中金" } } },
    };
    const mk = (n: string) => `${baseFor("white", "overview")}\n\n日柱纳音${n}。`;
    expect(runCritic("white", "overview", mk("砂中金"), { inputs }).passed).toBe(true);
    expect(rulesOf(runCritic("white", "overview", mk("海中金"), { inputs }))).toContain("nayin");
  });

  it("每段最多引两条，两条以内通过", () => {
    const two =
      "雪团纯白而尾黑，眼色金，相貌清朗，值得一说。\n\n《猫苑》云：〔引:maoyuan-maose-061〕与她相合。又《猫苑》云：〔引:maoyuan-maose-052〕亦与她相合，权作参照，不必当真。";
    expect(runCritic("white", "face", two).passed).toBe(true);
  });

  it("弱相合的条文有留余地的措辞才通过", () => {
    const base =
      "雪团毛色黑白相间，四蹄色白，额上有拦截纹，远看像穿了白袜，是一副很有精神的相貌，平日宜多梳理毛发，保持洁净。\n\n";
    const without = `${base}《猫苑》云：〔引:maoyuan-maose-073〕这就是雪团的相貌。`;
    const withHedge = `${base}《猫苑》云：〔引:maoyuan-maose-073〕只是部分相合，权作参照。`;
    expect(rulesOf(runCritic("bw", "face", without))).toContain("hedge");
    expect(runCritic("bw", "face", withHedge).passed).toBe(true);
  });

  it("未确认的特征可以提，只是不能当作已识别", () => {
    // 条文 030 的「尾长」已识别；它尚未确认的条件允许在文字里提到
    const hit = inputsOf("yellow").hits.find((h) => h.entryId === "maoyuan-xingxiang-030");
    expect(hit?.strength).toBe("partial");
    expect(hit && hit.unmatched.length).toBeGreaterThan(0);
  });

  it("流式半截文字：只查洗不掉的违规，且不查末尾", () => {
    const clean = baseFor("white", "overview");
    // 干净文字的任何前缀都通过
    for (let i = 0; i <= clean.length; i += 1) {
      const r = runCritic("white", "overview", clean.slice(0, i), { partial: true });
      expect(r.passed, `前缀 ${i}：${violationStrings(r).join("；")}`).toBe(true);
    }
    // 含「痛快」「细小物件」这类容易被劈开的词，逐字送出的每个前缀也都通过（「伤官」的情形由评测套件里盘面带伤官的组覆盖）
    const split = "灵巧顽皮，好动爱闹。宜将细小物件收好，门窗处多留心。凡事不必痛快与否，顺其自然便好，平日安闲将养。";
    for (let i = 0; i <= split.length; i += 1) {
      const r = runCritic("white", "overview", `${clean}${split.slice(0, i)}`, { partial: true });
      expect(r.passed, `劈词前缀 ${i}：${violationStrings(r).join("；")}`).toBe(true);
    }
    // 红线词写出来就拦，哪怕后面还没写完
    const bad = `${clean.slice(0, 40)}须防猫瘟与病症，${"后面还有很多字".repeat(3)}`;
    expect(rulesOf(runCritic("white", "overview", bad, { partial: true }))).toContain("redline");
    // 末尾 partialTail 个字以内的内容不查（可能是还没写完的词）
    const tail = loadCriticConfig(SPECIES, ROOT).limits.partialTail;
    const edge = `${clean.slice(0, 40)}须防猫瘟`;
    expect(edge.length).toBeLessThan(40 + tail);
    expect(runCritic("white", "overview", edge, { partial: true }).passed).toBe(true);
    // 半截文字不查长度与占位符
    expect(runCritic("white", "face", "雪团纯白。《猫苑》云：〔引:maoyuan-maose", { partial: true }).passed).toBe(true);
  });

  it("违规说明转成契约里的字符串数组", () => {
    const r = runCritic("white", "overview", `${baseFor("white", "overview")}\n\n她一定很乖。`);
    const strings = violationStrings(r);
    expect(strings.some((s) => s.startsWith("redline："))).toBe(true);
    expect(strings.every((s) => typeof s === "string")).toBe(true);
  });
});

describe("名词全集与数据", () => {
  it("古籍全部 136 条都进了防复述索引，含被过滤的 33 条", () => {
    expect(loreAll.length).toBe(136);
    expect(loreAll.length - shownIds.size).toBe(33);
    const universe = buildUniverse({
      config: loadCriticConfig(SPECIES, ROOT),
      redline: loadRedline(SPECIES, ROOT),
      vocab: { spec: { features: [] } } as unknown as CriticData["vocab"],
      phrases: composeDeps.phrases,
      sexTerms: composeDeps.prompts.terms.sex as CriticData["sexTerms"],
      lore: loreAll,
    });
    const ids = new Set(universe.grams.values());
    const hiddenWithGrams = loreAll.filter((e) => !shownIds.has(e.id) && normalizeForGrams(e.quote).length >= 8);
    expect(hiddenWithGrams.length).toBeGreaterThan(0);
    // 被过滤的条目也在索引里（有的条目与别条重叠，首次出现者记在名下，所以只要求大多数都在）
    const covered = hiddenWithGrams.filter((e) => ids.has(e.id)).length;
    expect(covered / hiddenWithGrams.length).toBeGreaterThan(0.8);
  });

  it("推演短语库不会撞上防复述与红线：短语本身不是古籍原文", () => {
    const universe = buildUniverse({
      config: loadCriticConfig(SPECIES, ROOT),
      redline: loadRedline(SPECIES, ROOT),
      vocab: composeDeps.faces!.vocab,
      phrases: composeDeps.phrases,
      sexTerms: composeDeps.prompts.terms.sex as CriticData["sexTerms"],
      lore: loreAll,
    });
    const n = loadCriticConfig(SPECIES, ROOT).limits.quoteGram;
    for (const { text } of allPhraseTexts(composeDeps.phrases)) {
      const chars = [...normalizeForGrams(text)];
      for (let i = 0; i + n <= chars.length; i++) {
        expect(universe.grams.has(chars.slice(i, i + n).join("")), `短语撞上古籍原文：${text}`).toBe(false);
      }
      expect(findRedlines(text, loadRedline(SPECIES, ROOT)), text).toEqual([]);
    }
  });

  it("参数文件的格式有校验", () => {
    const good = loadCriticConfig(SPECIES, ROOT);
    expect(good.limits.quoteGram).toBe(8);
    expect(() => parseCriticConfig({ schemaVersion: 1 })).toThrow(/校验失败/);
    expect(() => parseCriticConfig({ ...good, schemaVersion: 1, limits: { ...good.limits, quoteGram: 2 } })).toThrow(/校验失败/);
    expect(() => parseCriticConfig({ ...good, schemaVersion: 1, hedgeWords: [] })).toThrow(/校验失败/);
  });

  it("可以用别的数据建校验器（物种无关）", () => {
    const c = createCritic({
      config: loadCriticConfig(SPECIES, ROOT),
      redline: loadRedline(SPECIES, ROOT),
      vocab: composeDeps.faces!.vocab,
      phrases: composeDeps.phrases,
      sexTerms: { male: "雄性", female: "雌性", unknown: "性别未详" },
      lore: [],
    });
    expect(typeof c.check).toBe("function");
  });
});

describe("规模", () => {
  it("一节的校验在几毫秒内完成", () => {
    const text = baseFor("white", "face");
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) runCritic("white", "face", text);
    expect((performance.now() - t0) / 200).toBeLessThan(10);
  });
});

void critic;
