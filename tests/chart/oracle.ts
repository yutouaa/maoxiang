/**
 * 测试用的独立算法：不调用 tyme4ts，也不调用 lunar-javascript。
 *  - 节的交接时刻：astronomy-engine（太阳视黄经到 285°、315°…，MIT）
 *  - 年柱、月柱：立春换年；月支由节定；月干用「五虎遁」
 *  - 日柱：以 2000-01-01（戊午日）为锚点按天数推算
 *  - 纳音：六十甲子纳音表
 * 目的是给引擎一个「手算口径」的对照，而不是再抄一遍同一个库。
 */
import { SearchSunLongitude } from "astronomy-engine";

export const STEMS = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"] as const;
export const BRANCHES = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"] as const;

/** 十二个节：名称、太阳黄经、所管月份的地支下标（寅=2）。 */
export const JIE = [
  { name: "小寒", lon: 285, branch: 1 },
  { name: "立春", lon: 315, branch: 2 },
  { name: "惊蛰", lon: 345, branch: 3 },
  { name: "清明", lon: 15, branch: 4 },
  { name: "立夏", lon: 45, branch: 5 },
  { name: "芒种", lon: 75, branch: 6 },
  { name: "小暑", lon: 105, branch: 7 },
  { name: "立秋", lon: 135, branch: 8 },
  { name: "白露", lon: 165, branch: 9 },
  { name: "寒露", lon: 195, branch: 10 },
  { name: "立冬", lon: 225, branch: 11 },
  { name: "大雪", lon: 255, branch: 0 },
] as const;

export interface JieInstant {
  name: string;
  branch: number;
  /** UTC 时刻 */
  at: Date;
}

const cache = new Map<number, JieInstant[]>();

/** 某公历年内十二个节的交接时刻（按时间排序，每个公历月一个）。 */
export function jieInstants(year: number): JieInstant[] {
  const hit = cache.get(year);
  if (hit) return hit;
  const list = JIE.map((j, i) => {
    const found = SearchSunLongitude(j.lon, new Date(Date.UTC(year, i, 1)), 40);
    if (!found) throw new Error(`找不到 ${year} 年${j.name}`);
    return { name: j.name, branch: j.branch, at: found.date };
  });
  cache.set(year, list);
  return list;
}

export function gz(stemIndex: number, branchIndex: number): string {
  return `${STEMS[((stemIndex % 10) + 10) % 10]}${BRANCHES[((branchIndex % 12) + 12) % 12]}`;
}

/** 北京时间（UTC+8）的年月日时分秒。 */
export function shanghaiParts(at: Date) {
  const s = new Date(at.getTime() + 8 * 3600 * 1000);
  return {
    year: s.getUTCFullYear(),
    month: s.getUTCMonth() + 1,
    day: s.getUTCDate(),
    hour: s.getUTCHours(),
    minute: s.getUTCMinutes(),
    second: s.getUTCSeconds(),
  };
}

/** 北京时间某天某时刻对应的 UTC 时刻。 */
export function shanghaiToUtc(y: number, m: number, d: number, hh = 0, mm = 0, ss = 0): Date {
  return new Date(Date.UTC(y, m - 1, d, hh - 8, mm, ss));
}

/** 年柱、月柱（某一时刻，精确到秒）。 */
export function yearMonthPillarsAt(at: Date): { year: string; month: string } {
  const { year } = shanghaiParts(at);
  const lichun = jieInstants(year)[1]!;
  const gYear = at >= lichun.at ? year : year - 1;
  const yearStem = (gYear - 4) % 10;
  const yearBranch = (gYear - 4) % 12;

  const all = [...jieInstants(year - 1), ...jieInstants(year), ...jieInstants(year + 1)];
  let last = all[0]!;
  for (const j of all) {
    if (j.at <= at) last = j;
  }
  // 五虎遁：甲己之年丙作首（寅月起），乙庚之岁戊为头，丙辛岁首从庚起，丁壬壬寅顺水流，戊癸甲寅好追求。
  const yinStem = ((yearStem % 5) * 2 + 2) % 10;
  const offset = (last.branch - 2 + 12) % 12;
  return {
    year: gz(yearStem, yearBranch),
    month: gz(yinStem + offset, last.branch),
  };
}

/** 日柱：以 2000-01-01 为戊午日（六十甲子序号 54）推算。 */
export function dayPillarOf(y: number, m: number, d: number): string {
  const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(2000, 0, 1)) / 86400000);
  const idx = (((54 + days) % 60) + 60) % 60;
  return gz(idx, idx);
}

/** 没有出生时刻时的三柱：当天北京时间 12:00 起算。 */
export function noonPillars(y: number, m: number, d: number): { year: string; month: string; day: string } {
  const { year, month } = yearMonthPillarsAt(shanghaiToUtc(y, m, d, 12));
  return { year, month, day: dayPillarOf(y, m, d) };
}

// ---------- 十神、纳音（手工表）----------

const STEM_ELEMENT = ["木", "木", "火", "火", "土", "土", "金", "金", "水", "水"] as const;
const ORDER = ["木", "火", "土", "金", "水"] as const; // 相生顺序

/** 日主相对另一天干的十神。 */
export function tenGodByTable(dayStem: string, otherStem: string): string {
  const d = STEMS.indexOf(dayStem as (typeof STEMS)[number]);
  const o = STEMS.indexOf(otherStem as (typeof STEMS)[number]);
  const samePolarity = d % 2 === o % 2;
  const de = ORDER.indexOf(STEM_ELEMENT[d]!);
  const oe = ORDER.indexOf(STEM_ELEMENT[o]!);
  const diff = (oe - de + 5) % 5; // 0 同我，1 我生，2 我克，3 克我，4 生我
  const table: Record<number, [string, string]> = {
    0: ["比肩", "劫财"],
    1: ["食神", "伤官"],
    2: ["偏财", "正财"],
    3: ["七杀", "正官"],
    4: ["偏印", "正印"],
  };
  return table[diff]![samePolarity ? 0 : 1];
}

const NAYIN_PAIRS = [
  "海中金", "炉中火", "大林木", "路旁土", "剑锋金", "山头火", "涧下水", "城头土", "白蜡金", "杨柳木",
  "泉中水", "屋上土", "霹雳火", "松柏木", "长流水", "沙中金", "山下火", "平地木", "壁上土", "金箔金",
  "覆灯火", "天河水", "大驿土", "钗钏金", "桑柘木", "大溪水", "沙中土", "天上火", "石榴木", "大海水",
] as const;

/** 六十甲子纳音：每两个干支同一纳音。 */
export function nayinByTable(ganzhi: string): string {
  for (let i = 0; i < 60; i++) {
    if (gz(i, i) === ganzhi) return NAYIN_PAIRS[Math.floor(i / 2)]!;
  }
  throw new Error(`不是六十甲子：${ganzhi}`);
}

/** 六十甲子序号 0..59。 */
export function sixtyIndex(ganzhi: string): number {
  for (let i = 0; i < 60; i++) if (gz(i, i) === ganzhi) return i;
  throw new Error(`不是六十甲子：${ganzhi}`);
}
