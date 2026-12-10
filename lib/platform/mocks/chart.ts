import { HeavenStem, SolarDay, SolarTime } from "tyme4ts";
import type { ChartEngine, ChartJSON, Clock, PetInput } from "@/lib/contracts";
import { todayInShanghai } from "@/lib/contracts";

/**
 * 简化排盘：用 tyme4ts 算出真实的干支、十神、纳音，旺相休囚死与冲合刑害按常见口径写成简化版。
 * 只给 mock 模式、示例数据（scripts/build-fixtures.ts）与狗桩管线测试用；正式排盘在 lib/chart（T3）。
 * 不写任何物种字面量：物种取自入参。
 */
const ENGINE = { name: "tyme4ts", version: "1.5.6" };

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

function flowFor(dayStem: HeavenStem, pillarBranches: Record<"year" | "month" | "day", string>, asOf: { year: number; month: number; day: number }) {
  const today = sd(asOf).getSixtyCycleDay();
  const month = today.getSixtyCycleMonth();
  const year = month.getSixtyCycleYear();
  const days = month.getDays();
  const first = days[0].getSolarDay();
  const last = days[days.length - 1].getSolarDay();
  // 流年：立春起至次年立春前一日（简化：2 月 4 日至次年 2 月 3 日）
  const yc = year.getSixtyCycle();
  const mc = month.getSixtyCycle();
  return {
    asOf: dateStr(sd(asOf)),
    year: {
      ganzhi: yc.getName(),
      tenGod: dayStem.getTenStar(yc.getHeavenStem()).getName(),
      relations: relations(yc.getEarthBranch().getName(), pillarBranches),
      from: `${year.getYear()}-02-04`,
      to: `${year.getYear() + 1}-02-03`,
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

export function buildSimpleChart(input: PetInput, clock: Clock): ChartJSON {
  const asOf = todayInShanghai(clock.now());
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
    species: input.species,
    engine: ENGINE,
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
    flow: flowFor(dayStem, branches, asOf),
    masked: ["hour_pillar", "hour_based_traits"],
    warnings,
  };
  return chart as unknown as ChartJSON;
}

export function createMockChartEngine(): ChartEngine {
  return {
    computeChart: (input, clock) => buildSimpleChart(input, clock),
    computeFlow(chart, clock) {
      const asOf = todayInShanghai(clock.now());
      const dayStem = HeavenStem.fromName(chart.dayMaster.stem);
      const branches = { year: chart.pillars.year.branch, month: chart.pillars.month.branch, day: chart.pillars.day.branch };
      return flowFor(dayStem, branches, asOf) as ChartJSON["flow"];
    },
  };
}
