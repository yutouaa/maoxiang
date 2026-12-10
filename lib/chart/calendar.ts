/**
 * 对 tyme4ts 的薄封装：所有对底层库的调用集中在这里，其余模块只处理字符串与普通对象。
 */
import { SolarDay, SolarTerm, SolarTime } from "tyme4ts";
import { type ShanghaiDateTime, formatIso } from "./clock";
import { JIE_NAMES } from "./tables";

export interface GanzhiTriple {
  year: string;
  month: string;
  day: string;
}

/** 一个「节」的交接时刻（北京时间）。 */
export interface JieMoment {
  term: string;
  time: ShanghaiDateTime;
  /** ISO 8601，+08:00 */
  iso: string;
}

function solarTimeOf(t: ShanghaiDateTime): SolarTime {
  return SolarTime.fromYmdHms(t.year, t.month, t.day, t.hour, t.minute, t.second);
}

function toShanghaiTime(t: SolarTime): ShanghaiDateTime {
  return {
    year: t.getYear(),
    month: t.getMonth(),
    day: t.getDay(),
    hour: t.getHour(),
    minute: t.getMinute(),
    second: t.getSecond(),
  };
}

function momentOf(term: SolarTerm): JieMoment {
  const time = toShanghaiTime(term.getJulianDay().getSolarTime());
  return { term: term.getName(), time, iso: formatIso(time) };
}

/** 某一时刻的年、月、日三柱干支（年界按立春、月界按节，精确到秒）。 */
export function ganzhiAt(t: ShanghaiDateTime): GanzhiTriple {
  const hour = solarTimeOf(t).getSixtyCycleHour();
  return {
    year: hour.getYear().getName(),
    month: hour.getMonth().getName(),
    day: hour.getDay().getName(),
  };
}

/**
 * 某天正午的三柱。没有出生时刻时统一用它：
 * 按「日」取会把交节当天整天算进新月新年，按正午取则以交节时刻是否早于 12:00 为准。
 */
export function ganzhiAtNoon(year: number, month: number, day: number): GanzhiTriple {
  return ganzhiAt({ year, month, day, hour: 12, minute: 0, second: 0 });
}

/** 当天若有「节」交接（不含中气），返回其时刻。 */
export function jieOnDay(year: number, month: number, day: number): JieMoment | null {
  const termDay = SolarDay.fromYmd(year, month, day).getTermDay();
  if (termDay.getDayIndex() !== 0) return null;
  const term = termDay.getSolarTerm();
  return term.isJie() ? momentOf(term) : null;
}

/** 某公历月里的那个「节」（每个公历月恰有一个）。 */
export function jieInMonth(year: number, month: number): JieMoment {
  const name = JIE_NAMES[month - 1];
  if (name === undefined) throw new RangeError(`月份越界：${month}`);
  return momentOf(SolarTerm.fromName(year, name));
}

/** 公历年里的立春时刻。 */
export function lichunOf(year: number): JieMoment {
  return momentOf(SolarTerm.fromName(year, "立春"));
}

/** 某一时刻所在的「节月」：起始节与下一个节。 */
export function jieSpanAt(t: ShanghaiDateTime): { start: JieMoment; end: JieMoment } {
  let term = solarTimeOf(t).getTerm();
  if (!term.isJie()) term = term.next(-1);
  return { start: momentOf(term), end: momentOf(term.next(2)) };
}

/** 比较两个时刻，a 早于 b 返回 true。 */
export function isBefore(a: ShanghaiDateTime, b: ShanghaiDateTime): boolean {
  return solarTimeOf(a).isBefore(solarTimeOf(b));
}

/** 某时刻往前或往后偏移若干秒。 */
export function shiftSeconds(t: ShanghaiDateTime, seconds: number): ShanghaiDateTime {
  return toShanghaiTime(solarTimeOf(t).next(seconds));
}
