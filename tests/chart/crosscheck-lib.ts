/**
 * T3-4 对拍逻辑，供测试与报告脚本共用。
 *
 * 三个对照源：
 *  1. lunar-javascript（MIT，devDependency）：独立实现的万年历，同一作者体系，所以只能证明封装正确，
 *     不能证明节气时刻本身正确。
 *  2. astronomy-engine（MIT，devDependency）：按太阳视黄经直接求交节时刻，与万年历算法无关。
 *  3. 香港天文台节气表：容器的网络策略没有放行 www.hko.gov.hk，本次没有取到，见 docs/chart-rules.md。
 */
import { createRequire } from "node:module";
import { computeFlow } from "../../lib/chart";
import { type ChartJSON, fixedClock } from "../../lib/contracts";
import { compute } from "./helpers";
import { jieInstants, shanghaiParts } from "./oracle";

const require = createRequire(import.meta.url);

interface LunarEightChar {
  getYear(): string;
  getMonth(): string;
  getDay(): string;
  getYearShiShenGan(): string;
  getMonthShiShenGan(): string;
  getYearNaYin(): string;
  getMonthNaYin(): string;
  getDayNaYin(): string;
}
interface LunarObj {
  getEightChar(): LunarEightChar;
  getYearInGanZhiExact(): string;
  getMonthInGanZhiExact(): string;
  getYearInGanZhiByLiChun(): string;
  getMonthInGanZhi(): string;
  getDayInGanZhi(): string;
}
interface SolarStatic {
  fromYmdHms(y: number, m: number, d: number, hh: number, mm: number, ss: number): { getLunar(): LunarObj };
}
const { Solar } = require("lunar-javascript") as { Solar: SolarStatic };

export const CROSSCHECK_NOW = "2026-12-10T09:58:10Z";
const CLOCK = fixedClock(CROSSCHECK_NOW);

export interface Ymd {
  year: number;
  month: number;
  day: number;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 在 [from, to] 的公历日期里不放回地随机取 n 个，按日期排序。 */
export function randomDates(n: number, seed: number, from: Ymd, to: Ymd): Ymd[] {
  const lo = Date.UTC(from.year, from.month - 1, from.day) / 86400000;
  const hi = Date.UTC(to.year, to.month - 1, to.day) / 86400000;
  const rand = mulberry32(seed);
  const picked = new Set<number>();
  while (picked.size < n) picked.add(lo + Math.floor(rand() * (hi - lo + 1)));
  return [...picked]
    .sort((a, b) => a - b)
    .map((d) => {
      const dt = new Date(d * 86400000);
      return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
    });
}

export interface Diff {
  date: string;
  field: string;
  ours: string;
  theirs: string;
  /** 为 null 表示没有解释（应当为 0 条） */
  explanation: string | null;
}

const label = (d: Ymd) => `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;

export interface LunarResult {
  total: number;
  /** 与 lunar-javascript 在「当天 12:00 精确取法」下的差异（预期 0） */
  exactDiffs: Diff[];
  /** 与 lunar-javascript「按日取法」下的差异（预期只出现在正午之后交节的交节日） */
  byDayDiffs: Diff[];
  /** 十神、纳音的差异（预期 0） */
  factDiffs: Diff[];
  /** 交节日样本数（命中 boundary.jieDay） */
  jieDays: number;
}

function afterNoon(chart: ChartJSON): boolean {
  return Number(chart.boundary.termTime!.slice(11, 13)) >= 12;
}

export function crosscheckLunar(dates: Ymd[]): LunarResult {
  const out: LunarResult = { total: dates.length, exactDiffs: [], byDayDiffs: [], factDiffs: [], jieDays: 0 };
  for (const d of dates) {
    const chart = compute({ species: "testsp", birth: { mode: "exact", ...d } }, CLOCK);
    const lunar = Solar.fromYmdHms(d.year, d.month, d.day, 12, 0, 0).getLunar();
    const ec = lunar.getEightChar();
    const ours = { year: chart.pillars.year, month: chart.pillars.month, day: chart.pillars.day };
    if (chart.boundary.jieDay) out.jieDays++;

    const exact: [string, string, string][] = [
      ["年柱", ours.year.ganzhi, ec.getYear()],
      ["月柱", ours.month.ganzhi, ec.getMonth()],
      ["日柱", ours.day.ganzhi, ec.getDay()],
    ];
    for (const [field, a, b] of exact) {
      if (a !== b) out.exactDiffs.push({ date: label(d), field, ours: a, theirs: b, explanation: null });
    }

    const facts: [string, string, string][] = [
      ["年柱十神", ours.year.tenGod ?? "", ec.getYearShiShenGan()],
      ["月柱十神", ours.month.tenGod ?? "", ec.getMonthShiShenGan()],
      ["年柱纳音", ours.year.nayin, ec.getYearNaYin()],
      ["月柱纳音", ours.month.nayin, ec.getMonthNaYin()],
      ["日柱纳音", ours.day.nayin, ec.getDayNaYin()],
    ];
    for (const [field, a, b] of facts) {
      if (a !== b) out.factDiffs.push({ date: label(d), field, ours: a, theirs: b, explanation: null });
    }

    const byDay: [string, string, string][] = [
      ["年柱", ours.year.ganzhi, lunar.getYearInGanZhiByLiChun()],
      ["月柱", ours.month.ganzhi, lunar.getMonthInGanZhi()],
      ["日柱", ours.day.ganzhi, lunar.getDayInGanZhi()],
    ];
    for (const [field, a, b] of byDay) {
      if (a === b) continue;
      let explanation: string | null = null;
      const jie = chart.boundary;
      if (jie.jieDay && afterNoon(chart)) {
        const hhmm = jie.termTime!.slice(11, 16);
        if (field === "月柱" || (field === "年柱" && jie.term === "立春")) {
          explanation = `交节日：${jie.term} ${hhmm} 交节，在正午之后。按日取法整天算新${field === "月柱" ? "月" : "年"}，正午起算仍属旧${field === "月柱" ? "月" : "年"}。`;
        }
      }
      out.byDayDiffs.push({ date: label(d), field, ours: a, theirs: b, explanation });
    }
  }
  return out;
}

export interface FlowResult {
  total: number;
  diffs: Diff[];
}

/** 随机时刻的流年、流月与 lunar-javascript 的精确取法对拍。 */
export function crosscheckFlow(n: number, seed: number, fromYear: number, toYear: number): FlowResult {
  const rand = mulberry32(seed);
  const lo = Date.UTC(fromYear, 0, 1);
  const span = Date.UTC(toYear + 1, 0, 1) - lo;
  const basis = compute({ species: "testsp", birth: { mode: "exact", year: 2020, month: 5, day: 20 } }, CLOCK);
  const diffs: Diff[] = [];
  for (let i = 0; i < n; i++) {
    const at = new Date(lo + Math.floor(rand() * span));
    const p = shanghaiParts(at);
    const flow = computeFlow(basis, fixedClock(at.toISOString()));
    const lunar = Solar.fromYmdHms(p.year, p.month, p.day, p.hour, p.minute, p.second).getLunar();
    const when = `${label(p)} ${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}:${String(p.second).padStart(2, "0")}`;
    const pairs: [string, string, string][] = [
      ["流年", flow.year.ganzhi, lunar.getYearInGanZhiExact()],
      ["流月", flow.month.ganzhi, lunar.getMonthInGanZhiExact()],
    ];
    for (const [field, a, b] of pairs) {
      if (a !== b) diffs.push({ date: when, field, ours: a, theirs: b, explanation: null });
    }
  }
  return { total: n, diffs };
}

/**
 * 引擎报告的某公历月的节时刻。走「只知年月」的路径取当月的节：
 * 不依赖日期落在哪一天，交节时刻贴近 0 点时也不会因为日期差一天而取不到。
 */
function engineJieTime(year: number, month: number, expectedTerm: string): string {
  const chart = compute(
    { species: "testsp", birth: { mode: "year_month", year, month, adoption: { year, month, day: 1 } } },
    CLOCK,
  );
  if (chart.boundary.term !== expectedTerm || !chart.boundary.termTime) {
    throw new Error(`${year} 年 ${month} 月应为${expectedTerm}，引擎给出 ${String(chart.boundary.term)}`);
  }
  return chart.boundary.termTime;
}

export interface JieDeviation {
  total: number;
  maxSeconds: number;
  meanAbsSeconds: number;
  over60: { term: string; at: string; seconds: number }[];
}

/** 1990 到 2026 年全部节的交接时刻：tyme4ts 对 astronomy-engine（太阳视黄经）。 */
export function compareJieTimes(fromYear: number, toYear: number): JieDeviation {
  let total = 0;
  let sum = 0;
  let max = 0;
  const over60: JieDeviation["over60"] = [];
  for (let y = fromYear; y <= toYear; y++) {
    for (const [i, j] of jieInstants(y).entries()) {
      const term = engineJieTime(y, i + 1, j.name);
      const seconds = (new Date(term).getTime() - j.at.getTime()) / 1000;
      total++;
      sum += Math.abs(seconds);
      max = Math.max(max, Math.abs(seconds));
      if (Math.abs(seconds) > 60) over60.push({ term: j.name, at: term, seconds });
    }
  }
  return { total, maxSeconds: max, meanAbsSeconds: sum / total, over60 };
}

export interface JieSample {
  year: number;
  term: string;
  ours: string;
  astro: string;
  seconds: number;
}

const iso = (at: Date) => {
  const p = shanghaiParts(at);
  const z = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${z(p.month)}-${z(p.day)} ${z(p.hour)}:${z(p.minute)}:${z(p.second)}`;
};

/** 逐个节列出两边的时刻与相差秒数（北京时间）。 */
export function jieSamples(years: number[]): JieSample[] {
  const rows: JieSample[] = [];
  for (const y of years) {
    for (const [i, j] of jieInstants(y).entries()) {
      const ours = new Date(engineJieTime(y, i + 1, j.name));
      rows.push({
        year: y,
        term: j.name,
        ours: iso(ours),
        astro: iso(j.at),
        seconds: Math.round((ours.getTime() - j.at.getTime()) / 1000),
      });
    }
  }
  return rows;
}
