/**
 * T3-1：三柱封装。
 *
 * 没有出生时刻，所以只出年、月、日三柱，时柱恒为 null。
 * 统一用「当天 12:00」起算，并在交节日标记出来（按日取会把交节当天整天算进新月新年）。
 */
import {
  type GanzhiTriple,
  type JieMoment,
  ganzhiAt,
  ganzhiAtNoon,
  jieInMonth,
  jieOnDay,
  shiftSeconds,
} from "./calendar";
import type { ShanghaiDateTime } from "./clock";
import { LICHUN, YEAR_MONTH_REFERENCE_DAY } from "./tables";
import type { Birth, BirthMode, Boundary, Confidence, PillarSource } from "./types";

export interface PillarMeta {
  source: PillarSource;
  confidence: Confidence;
  note?: string;
}

export interface PillarPlan {
  mode: BirthMode;
  ganzhi: GanzhiTriple;
  meta: { year: PillarMeta; month: PillarMeta; day: PillarMeta };
  boundary: Boundary;
  warnings: string[];
}

const DOWNGRADE: Record<Confidence, Confidence> = { high: "medium", medium: "low", low: "low" };

const pad2 = (n: number) => String(n).padStart(2, "0");
const hhmm = (t: ShanghaiDateTime) => `${pad2(t.hour)}:${pad2(t.minute)}`;

/** 交节前一秒与交节当刻的干支，用来说明「如果实际出生在交节前后」会差在哪里。 */
function aroundJie(jie: JieMoment): { before: GanzhiTriple; after: GanzhiTriple } {
  return { before: ganzhiAt(shiftSeconds(jie.time, -1)), after: ganzhiAt(jie.time) };
}

function boundaryOf(jie: JieMoment | null): Boundary {
  return jie
    ? { jieDay: true, term: jie.term, termTime: jie.iso, assumption: "noon" }
    : { jieDay: false, assumption: "noon" };
}

/** 精确日期与到家日共用：当天正午起算，交节日降一档并写明差别。 */
function planFromDate(
  mode: "exact" | "adoption",
  y: number,
  m: number,
  d: number,
): PillarPlan {
  const source: PillarSource = mode === "exact" ? "birth" : "adoption";
  const base: Confidence = mode === "exact" ? "high" : "medium";
  const ganzhi = ganzhiAtNoon(y, m, d);
  const jie = jieOnDay(y, m, d);

  const meta = {
    year: { source, confidence: base } as PillarMeta,
    month: { source, confidence: base } as PillarMeta,
    day: { source, confidence: base } as PillarMeta,
  };
  const warnings: string[] = [];
  const dateLabel = mode === "exact" ? "出生日" : "到家日";

  if (mode === "adoption") {
    warnings.push("未知出生日期：三柱均按到家日起盘（到家日盘），不是出生盘。");
  }

  if (jie) {
    const { before, after } = aroundJie(jie);
    const clock = hhmm(jie.time);
    const lead = `当天${jie.term}交节（${clock}），无出生时刻，按正午起算`;
    meta.month = {
      source,
      confidence: DOWNGRADE[base],
      note: `${lead}；交节前月柱${before.month}，交节后${after.month}。`,
    };
    if (jie.term === LICHUN) {
      meta.year = {
        source,
        confidence: DOWNGRADE[base],
        note: `${lead}；交节前年柱${before.year}，交节后${after.year}。`,
      };
    }
    const affected = jie.term === LICHUN ? "年柱和月柱" : "月柱";
    warnings.push(
      `${dateLabel}是交节日（${jie.term} ${clock}）：无出生时刻，按正午起算，${affected}可能与实际不同。`,
    );
  }

  return { mode, ganzhi, meta, boundary: boundaryOf(jie), warnings };
}

/** 只知年月：年、月柱取当月参照日，日柱用到家日代用。 */
function planFromYearMonth(
  year: number,
  month: number,
  adoption: { year: number; month: number; day: number },
  today: ShanghaiDateTime,
): PillarPlan {
  // 出生月就是当月时，参照日不能晚于今天：不可能生在未来。
  const inCurrentMonth = year === today.year && month === today.month;
  const refDay = inCurrentMonth
    ? Math.min(YEAR_MONTH_REFERENCE_DAY, today.day)
    : YEAR_MONTH_REFERENCE_DAY;

  const ref = ganzhiAtNoon(year, month, refDay);
  const adopted = ganzhiAtNoon(adoption.year, adoption.month, adoption.day);
  const jie = jieInMonth(year, month);
  const { before, after } = aroundJie(jie);
  const clock = hhmm(jie.time);
  const where = `当月${jie.term}在${jie.time.day}日 ${clock}`;
  const isLichun = jie.term === LICHUN;

  const month_: PillarMeta = {
    source: "birth",
    confidence: "medium",
    note: `只知年月，按当月${refDay}日起算；${where}交节，交节前月柱${before.month}，交节后${after.month}。`,
  };
  const year_: PillarMeta = isLichun
    ? {
        source: "birth",
        confidence: "medium",
        note: `${where}交节，交节前年柱${before.year}，交节后${after.year}。`,
      }
    : { source: "birth", confidence: "high" };
  const day_: PillarMeta = {
    source: "substitute",
    confidence: "low",
    note: "只知年月，日柱用到家日代用，仅供参考。",
  };

  const warnings = [
    `只知出生年月：日柱用到家日代用，月柱按当月${refDay}日起算。`,
    isLichun
      ? `当月${jie.term}交节在${jie.time.day}日，出生在此之前的话，年柱与月柱都会不同。`
      : `当月${jie.term}交节在${jie.time.day}日，出生在此之前的话，月柱会不同。`,
  ];

  return {
    mode: "year_month",
    ganzhi: { year: ref.year, month: ref.month, day: adopted.day },
    meta: { year: year_, month: month_, day: day_ },
    // 只知年月时没有「出生日」，jieDay 恒为 false；term 与 termTime 给的是当月的节，供解读层提示。
    boundary: { jieDay: false, term: jie.term, termTime: jie.iso, assumption: "noon" },
    warnings,
  };
}

export function planPillars(birth: Birth, today: ShanghaiDateTime): PillarPlan {
  switch (birth.mode) {
    case "exact":
      return planFromDate("exact", birth.year, birth.month, birth.day);
    case "adoption":
      return planFromDate("adoption", birth.year, birth.month, birth.day);
    case "year_month":
      return planFromYearMonth(birth.year, birth.month, birth.adoption, today);
  }
}
