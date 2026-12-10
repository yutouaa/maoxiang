/**
 * 生成 fixtures/cat 下的三组猫样例（精确日期、只知年月、到家日）。
 * 运行：npx tsx scripts/build-fixtures.ts
 *
 * 说明：
 * - 盘面里的干支、十神、纳音来自 tyme4ts，只用来让样例数据真实可信；排盘算法的正式实现在 lib/chart（T3），
 *   T3 合并后以 computeChart 的输出为准，必要时重新生成本目录。这里的旺相休囚死、冲合刑害是按常见口径写的简化版。
 * - 古籍引文逐字取自 species/cat/lore，不手写。
 * - 解读文字是样例，不代表最终措辞（T5 的提示词与短语库另行实现）。
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { HeavenStem, SolarDay, SolarTime } from "tyme4ts";
import {
  checkEventSequence,
  encodeEvent,
  readingRecordSchema,
  resultPath,
  streamEventSchema,
  type ChartJSON,
  type FeaturesJSON,
  type LoreHit,
  type PetInput,
  type ReadingJSON,
  type StreamEvent,
} from "../lib/contracts";

const root = path.resolve(import.meta.dirname, "..");
const outRoot = path.join(root, "fixtures", "cat");
const ASOF = "2026-12-10";
const SPECIES = "cat";

// ------------------------------------------------------------------ 古籍
interface RawEntry {
  id: string;
  book: string;
  source_layer: string;
  source_marker: string | null;
  polarity: "褒" | "贬" | "中性" | "无法判定";
  quote: string;
  conditions: { feature: string; value: string }[];
  site_hidden?: boolean;
}
const entries = new Map<string, RawEntry>();
for (const f of ["03-条目-猫苑.json", "03-条目-猫乘.json"]) {
  const list = JSON.parse(readFileSync(path.join(root, "species/cat/lore", f), "utf8")) as RawEntry[];
  for (const e of list) entries.set(e.id, e);
}
function hit(id: string, strength: "full" | "partial", matched: [string, string][]): LoreHit {
  const e = entries.get(id);
  if (!e) throw new Error(`古籍里没有 ${id}`);
  if (e.site_hidden || e.polarity === "贬") throw new Error(`${id} 不在可展示集`);
  return {
    entryId: id,
    strength,
    matched: matched.map(([feature, value]) => ({ feature, value })),
    quote: e.quote,
    citation: { book: e.book, layer: e.source_layer, marker: e.source_marker },
    polarity: e.polarity,
  };
}

// ------------------------------------------------------------------ 简化排盘（样例用）
const ELEMENT_OF_BRANCH: Record<string, string> = {
  子: "水", 丑: "土", 寅: "木", 卯: "木", 辰: "土", 巳: "火", 午: "火", 未: "土", 申: "金", 酉: "金", 戌: "土", 亥: "水",
};
const SEASON_OF_BRANCH: Record<string, string> = { ...ELEMENT_OF_BRANCH };
const PRODUCES: Record<string, string> = { 木: "火", 火: "土", 土: "金", 金: "水", 水: "木" };
const CONTROLS: Record<string, string> = { 木: "土", 土: "水", 水: "火", 火: "金", 金: "木" };

function seasonState(dayElement: string, monthBranch: string): "旺" | "相" | "休" | "囚" | "死" {
  const s = SEASON_OF_BRANCH[monthBranch];
  if (dayElement === s) return "旺";
  if (PRODUCES[s] === dayElement) return "相";
  if (PRODUCES[dayElement] === s) return "休";
  if (CONTROLS[dayElement] === s) return "囚";
  return "死";
}

const CLASH = new Set(["子午", "丑未", "寅申", "卯酉", "辰戌", "巳亥"]);
const COMBINE = new Set(["子丑", "寅亥", "卯戌", "辰酉", "巳申", "午未"]);
const HARM = new Set(["子未", "丑午", "寅巳", "卯辰", "申亥", "酉戌"]);
const PUNISH = new Set(["子卯", "寅巳", "巳申", "寅申", "丑戌", "戌未", "丑未"]);
const SELF_PUNISH = new Set(["午", "酉", "亥", "辰"]);

function relations(branch: string, pillars: Record<"year" | "month" | "day", string>) {
  const out: { type: "冲" | "合" | "刑" | "害" | "破"; with: "year" | "month" | "day" }[] = [];
  for (const k of ["year", "month", "day"] as const) {
    const other = pillars[k];
    const pair = (a: string, b: string) => [a + b, b + a];
    const has = (set: Set<string>) => pair(branch, other).some((p) => set.has(p));
    if (has(CLASH)) out.push({ type: "冲", with: k });
    if (has(COMBINE)) out.push({ type: "合", with: k });
    if (has(PUNISH) || (branch === other && SELF_PUNISH.has(branch))) out.push({ type: "刑", with: k });
    if (has(HARM)) out.push({ type: "害", with: k });
  }
  return out;
}

const ymd = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const sd = (d: { year: number; month: number; day: number }) => SolarDay.fromYmd(d.year, d.month, d.day);
const dateStr = (s: SolarDay) => ymd(s.getYear(), s.getMonth(), s.getDay());

function eightChar(y: number, m: number, d: number) {
  // 正午起算（总则：交节当天整天按正午计）；只取年月日三柱
  return SolarTime.fromYmdHms(y, m, d, 12, 0, 0).getSixtyCycleHour().getEightChar();
}

function pillarOf(
  sc: ReturnType<ReturnType<typeof eightChar>["getYear"]>,
  dayStem: HeavenStem,
  isDay: boolean,
  source: "birth" | "adoption" | "substitute",
  confidence: "high" | "medium" | "low",
  note?: string,
) {
  const stem = sc.getHeavenStem();
  const branch = sc.getEarthBranch();
  return {
    ganzhi: sc.getName(),
    stem: stem.getName(),
    branch: branch.getName(),
    stemElement: stem.getElement().getName(),
    branchElement: branch.getElement().getName(),
    tenGod: isDay ? null : dayStem.getTenStar(stem).getName(),
    nayin: sc.getSound().getName(),
    source,
    confidence,
    ...(note ? { note } : {}),
  };
}

function flowFor(dayStem: HeavenStem, pillarBranches: Record<"year" | "month" | "day", string>) {
  const today = sd({ year: 2026, month: 12, day: 10 }).getSixtyCycleDay();
  const month = today.getSixtyCycleMonth();
  const year = month.getSixtyCycleYear();
  const days = month.getDays();
  const first = days[0].getSolarDay();
  const last = days[days.length - 1].getSolarDay();
  // 流年：立春起至次年立春前一日（样例取 2026-02-04 至 2027-02-03）
  const yc = year.getSixtyCycle();
  const mc = month.getSixtyCycle();
  return {
    asOf: ASOF,
    year: {
      ganzhi: yc.getName(),
      tenGod: dayStem.getTenStar(yc.getHeavenStem()).getName(),
      relations: relations(yc.getEarthBranch().getName(), pillarBranches),
      from: "2026-02-04",
      to: "2027-02-03",
    },
    month: {
      ganzhi: mc.getName(),
      tenGod: dayStem.getTenStar(mc.getHeavenStem()).getName(),
      relations: relations(mc.getEarthBranch().getName(), pillarBranches),
      from: dateStr(first),
      to: dateStr(last),
    },
  };
}

function buildChart(input: PetInput): ChartJSON {
  const b = input.birth;
  let y: number, m: number, d: number; // 年月柱取的日期
  let dy: number, dm: number, dd: number; // 日柱取的日期
  let jieCheck: { year: number; month: number; day: number };
  if (b.mode === "exact") {
    [y, m, d] = [b.year, b.month, b.day];
    [dy, dm, dd] = [y, m, d];
    jieCheck = b;
  } else if (b.mode === "year_month") {
    [y, m, d] = [b.year, b.month, 15];
    [dy, dm, dd] = [b.adoption.year, b.adoption.month, b.adoption.day];
    jieCheck = { year: b.year, month: b.month, day: 15 };
  } else {
    [y, m, d] = [b.year, b.month, b.day];
    [dy, dm, dd] = [y, m, d];
    jieCheck = b;
  }
  const ymEc = eightChar(y, m, d);
  const dEc = eightChar(dy, dm, dd);
  const dayCycle = dEc.getDay();
  const dayStem = dayCycle.getHeavenStem();
  const ysrc = b.mode === "adoption" ? "adoption" : "birth";
  const ymConf = b.mode === "year_month" ? "medium" : b.mode === "adoption" ? "low" : "high";
  const daySrc = b.mode === "year_month" ? "substitute" : ysrc;
  const dayConf = b.mode === "year_month" ? "low" : ymConf;

  const term = sd(jieCheck).getTerm();
  const termIsJie = term.isJie();
  const jieDay = b.mode !== "year_month" && termIsJie && term.getJulianDay().getSolarTime().getDay() === jieCheck.day &&
    term.getJulianDay().getSolarTime().getMonth() === jieCheck.month;
  const termTime = jieDay ? term.getJulianDay().getSolarTime() : null;

  const pillars = {
    year: pillarOf(ymEc.getYear(), dayStem, false, ysrc, ymConf),
    month: pillarOf(ymEc.getMonth(), dayStem, false, ysrc, ymConf),
    day: pillarOf(dayCycle, dayStem, true, daySrc, dayConf, b.mode === "year_month" ? "日柱用到家日代用" : undefined),
    hour: null,
  };
  const six = [pillars.year, pillars.month, pillars.day];
  const elements: Record<string, number> = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 };
  for (const p of six) {
    elements[p.stemElement] += 1;
    elements[p.branchElement] += 1;
  }

  const warnings: string[] = [];
  if (b.mode === "year_month") {
    // 当月是否有「节」（非中气）：从 1 日起扫描
    for (let day = 1; day <= 31; day++) {
      try {
        const s = SolarDay.fromYmd(y, m, day);
        if (s.getMonth() !== m) break;
        const tm = s.getTerm();
        if (tm.isJie() && tm.getJulianDay().getSolarTime().getDay() === day && tm.getJulianDay().getSolarTime().getMonth() === m) {
          warnings.push(`${y} 年 ${m} 月 ${day} 日交${tm.getName()}，月初交节前出生者月柱可能不同`);
        }
      } catch {
        break;
      }
    }
  }
  if (jieDay && termTime) {
    const hhmm = `${String(termTime.getHour()).padStart(2, "0")}:${String(termTime.getMinute()).padStart(2, "0")}`;
    warnings.push(`当日恰逢${term.getName()}（${hhmm} 交节），按当日正午起算，交节前后出生者年柱月柱可能不同`);
  }

  const branches = { year: pillars.year.branch, month: pillars.month.branch, day: pillars.day.branch };
  const chart = {
    schemaVersion: 1,
    species: SPECIES,
    engine: { name: "tyme4ts", version: "1.5.6" },
    mode: b.mode,
    pillars,
    dayMaster: {
      stem: dayStem.getName(),
      element: dayStem.getElement().getName(),
      yinYang: dayStem.getYinYang() === 1 ? "yang" : "yin",
      seasonState: seasonState(dayStem.getElement().getName(), pillars.month.branch),
    },
    elements,
    boundary: {
      jieDay,
      ...(jieDay && termTime
        ? { term: term.getName(), termTime: `${ymd(termTime.getYear(), termTime.getMonth(), termTime.getDay())}T${String(termTime.getHour()).padStart(2, "0")}:${String(termTime.getMinute()).padStart(2, "0")}:00+08:00` }
        : {}),
      assumption: "noon",
    },
    flow: flowFor(dayStem, branches),
    masked: ["hour_pillar", "hour_based_traits"],
    warnings,
  };
  return chart as unknown as ChartJSON;
}

// ------------------------------------------------------------------ 三组样例
interface Sample {
  dir: "exact" | "year-month" | "adoption";
  id: string;
  input: PetInput;
  features: FeaturesJSON;
  hits: LoreHit[];
}

const visionModel = { provider: "fixture", name: "fixture-vision", promptVersion: "fixture-v1" };

const samples: Sample[] = [
  {
    dir: "exact",
    id: "fixtureExact0000001",
    input: { schemaVersion: 1, species: SPECIES, name: "雪团", sex: "female", birth: { mode: "exact", year: 2021, month: 6, day: 15 } },
    features: {
      schemaVersion: 1,
      species: SPECIES,
      status: "ok",
      quality: { isTarget: true, single: true, frontal: true, sharp: true, safe: true, reasons: [] },
      features: [
        { feature: "毛色", value: "纯白", confidence: 0.93, source: "model" },
        { feature: "尾色", value: "黑", confidence: 0.81, source: "model" },
        { feature: "眼色", value: "金", confidence: 0.74, source: "model" },
      ],
      model: visionModel,
    },
    hits: [
      hit("maoyuan-maose-061", "full", [["毛色", "纯白"], ["尾色", "黑"]]),
      hit("maocheng-minghao-001", "full", [["毛色", "纯白"]]),
      hit("maoyuan-xingxiang-009", "full", [["眼色", "金"]]),
    ],
  },
  {
    dir: "year-month",
    id: "fixtureYearMonth001",
    input: {
      schemaVersion: 1,
      species: SPECIES,
      name: "铁蛋",
      sex: "male",
      birth: { mode: "year_month", year: 2023, month: 3, adoption: { year: 2023, month: 5, day: 20 } },
    },
    features: {
      schemaVersion: 1,
      species: SPECIES,
      status: "partial",
      quality: { isTarget: true, single: true, frontal: true, sharp: true, safe: true, reasons: [] },
      features: [
        { feature: "毛色", value: "纯黑", confidence: 0.9, source: "model" },
        { feature: "眼色", value: "金银色", confidence: 0.62, source: "model" },
      ],
      model: visionModel,
    },
    hits: [
      hit("maoyuan-maose-050", "full", [["毛色", "纯黑"]]),
      hit("maocheng-xingti-012", "full", [["毛色", "纯黑"]]),
      hit("maoyuan-xingxiang-008", "partial", [["眼色", "金银色"]]),
    ],
  },
  {
    dir: "adoption",
    id: "fixtureAdoption0001",
    input: { schemaVersion: 1, species: SPECIES, name: "小满", sex: "unknown", birth: { mode: "adoption", year: 2024, month: 2, day: 4 } },
    features: {
      schemaVersion: 1,
      species: SPECIES,
      status: "manual",
      quality: null,
      features: [
        { feature: "毛色", value: "黑", confidence: 1, source: "user" },
        { feature: "腹色", value: "白", confidence: 1, source: "user" },
      ],
      model: { provider: "none", name: "none", promptVersion: "-" },
    },
    hits: [
      hit("maocheng-minghao-002", "full", [["毛色", "黑"], ["腹色", "白"]]),
      hit("maocheng-xingti-022", "full", [["毛色", "黑"]]),
    ],
  },
];

// ------------------------------------------------------------------ 解读样例
const FIXED_MODEL = { provider: "fixture", name: "fixture-text", promptVersion: "fixture-v1" };
const RULES_MODEL = { provider: "rules", name: "rules", promptVersion: "rules-v1" };

// 旺相休囚死的样例措辞（避开直白字眼；正式短语库由 T5-3 提供）
const STATE_PHRASE: Record<string, string> = {
  旺: "日主当令而旺",
  相: "日主得令相扶",
  休: "日主处休养之位",
  囚: "日主受制而宜守",
  死: "日主处退藏之位",
};

function buildReading(s: Sample, chart: ChartJSON, rules: boolean): ReadingJSON {
  const { name } = s.input;
  const dm = chart.dayMaster;
  const cite = (h: LoreHit) => `「${h.quote}」`;
  const [h1, h2, h3] = s.hits;
  const citations = s.hits.map((h) => ({
    id: h.entryId,
    quote: h.quote,
    book: h.citation.book,
    layer: h.citation.layer,
    marker: h.citation.marker,
  }));
  const wuxing = Object.entries(chart.elements)
    .filter(([, n]) => n >= 2)
    .map(([k]) => k)
    .join("、");
  const yearFlow = chart.flow.year;
  const monthFlow = chart.flow.month;

  const sections: ReadingJSON["sections"] = [
    {
      key: "overview",
      title: "命格总评",
      blocks: [
        {
          text: `${name}日主${dm.stem}${dm.element}，生于${chart.pillars.month.branch}月，${STATE_PHRASE[dm.seasonState]}；五行以${wuxing || "各行均衡"}为多。此为据五行生克的推演，聊供一哂。`,
          basis: "derived",
          citeIds: [],
        },
      ],
    },
    {
      key: "face",
      title: "面相与毛色",
      blocks: rules
        ? s.hits.map((h) => ({ text: `《${h.citation.book}》载：${cite(h)}`, basis: "classic" as const, citeIds: [h.entryId] }))
        : [
            { text: `观其毛色，${h1.citation.book}云：${cite(h1)}。`, basis: "classic", citeIds: [h1.entryId] },
            ...(h2 ? [{ text: `又有说法：${cite(h2)}。`, basis: "classic" as const, citeIds: [h2.entryId] }] : []),
            ...(h3 ? [{ text: `论其神态：${cite(h3)}。`, basis: "classic" as const, citeIds: [h3.entryId] }] : []),
          ],
    },
    {
      key: "year",
      title: "今年",
      blocks: [
        {
          text: `今岁${yearFlow.ganzhi}年，对日主为${yearFlow.tenGod}，宜守常、勤梳洗、少迁移。以上据五行生克推演，不作定论。`,
          basis: "derived",
          citeIds: [],
        },
      ],
    },
    {
      key: "month",
      title: "本月",
      blocks: [
        {
          text: `本月${monthFlow.ganzhi}月（${monthFlow.from} 至 ${monthFlow.to}），对日主为${monthFlow.tenGod}，起居宜规律，天寒添暖窝。据五行生克推演。`,
          basis: "derived",
          citeIds: [],
        },
      ],
    },
  ];

  return {
    schemaVersion: 1,
    species: SPECIES,
    generatedBy: rules ? "rules" : "llm",
    degradedReason: rules ? "timeout" : null,
    sections,
    citations,
    critic: { passed: true, retried: false, violations: [] },
    model: rules ? RULES_MODEL : FIXED_MODEL,
  };
}

// ------------------------------------------------------------------ 事件流
function chunk(text: string, size: number): string[] {
  const chars = [...text];
  const out: string[] = [];
  for (let i = 0; i < chars.length; i += size) out.push(chars.slice(i, i + size).join(""));
  return out;
}

function buildEvents(s: Sample, reading: ReadingJSON, degraded: ReadingJSON | null): StreamEvent[] {
  const lore = { schemaVersion: 1 as const, species: SPECIES, hits: s.hits };
  const events: StreamEvent[] = [{ type: "lore", data: lore }];
  const emitDeltas = (r: ReadingJSON, onlyFirst = false) => {
    for (const sec of r.sections) {
      for (const b of sec.blocks) {
        for (const piece of chunk(b.text, 12)) {
          events.push({ type: "delta", data: { sectionKey: sec.key, text: piece } });
        }
        if (onlyFirst) return;
      }
    }
  };
  if (!degraded) {
    emitDeltas(reading);
    events.push({ type: "reading", data: reading });
  } else {
    // 流式中途模型超时：已发出一部分文字，随后降级为规则版
    emitDeltas(reading, true);
    events.push({ type: "degraded", data: { reason: "timeout", fallback: "rules" } });
    events.push({ type: "reading", data: degraded });
  }
  events.push({ type: "done", data: { id: s.id, shareUrl: resultPath(SPECIES, s.id) } });
  return events;
}

// ------------------------------------------------------------------ 写文件
function write(file: string, value: unknown) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}

for (const s of samples) {
  const chart = buildChart(s.input);
  const reading = buildReading(s, chart, false);
  const readingDegraded = buildReading(s, chart, true);
  const lore = { schemaVersion: 1, species: SPECIES, hits: s.hits };
  const record = {
    schemaVersion: 1,
    species: SPECIES,
    id: s.id,
    status: "ready",
    createdAt: "2026-12-10T10:00:00+08:00",
    expiresAt: "2027-06-08T10:00:00+08:00",
    input: { name: s.input.name, sex: s.input.sex, mode: s.input.birth.mode },
    chart,
    features: s.features,
    lore,
    reading,
  };
  readingRecordSchema.parse(record);

  const events = buildEvents(s, reading, null);
  const eventsDegraded = buildEvents(s, reading, readingDegraded);
  for (const list of [events, eventsDegraded]) {
    list.forEach((e) => streamEventSchema.parse(e));
    const problems = checkEventSequence(list);
    if (problems.length > 0) throw new Error(`${s.dir} 的事件序列不合规：${problems.join("；")}`);
  }

  const dir = path.join(outRoot, s.dir);
  write(path.join(dir, "input.json"), s.input);
  write(path.join(dir, "chart.json"), chart);
  write(path.join(dir, "features.json"), s.features);
  write(path.join(dir, "lore.json"), lore);
  write(path.join(dir, "reading.json"), reading);
  write(path.join(dir, "reading-degraded.json"), readingDegraded);
  write(path.join(dir, "record.json"), record);
  writeFileSync(path.join(dir, "events.ndjson"), events.map(encodeEvent).join(""), "utf8");
  writeFileSync(path.join(dir, "events-degraded.ndjson"), eventsDegraded.map(encodeEvent).join(""), "utf8");
  console.log(`${s.dir}: ${chart.pillars.year.ganzhi} ${chart.pillars.month.ganzhi} ${chart.pillars.day.ganzhi}，日主 ${chart.dayMaster.stem}，${chart.dayMaster.seasonState}`);
}

// 额外：照片被拒的识别结果（质检不通过，仍可手选）
write(path.join(outRoot, "features-rejected.json"), {
  schemaVersion: 1,
  species: SPECIES,
  status: "rejected",
  quality: { isTarget: true, single: false, frontal: true, sharp: false, safe: true, reasons: ["multiple_subjects", "blurry"] },
  features: [],
  model: visionModel,
} satisfies FeaturesJSON);

// 额外：没有照片、直接手选之前的空状态
write(path.join(outRoot, "features-empty.json"), {
  schemaVersion: 1,
  species: SPECIES,
  status: "manual",
  quality: null,
  features: [],
  model: { provider: "none", name: "none", promptVersion: "-" },
} satisfies FeaturesJSON);

