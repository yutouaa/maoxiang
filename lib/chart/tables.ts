import type { NatalPillarKey, RelationType } from "./types";

/** 固定使用的底层库版本，由测试对照 node_modules 里的 package.json。 */
export const ENGINE_NAME = "tyme4ts" as const;
export const ENGINE_VERSION = "1.5.6";

/** 支持的最早年份（含）。 */
export const MIN_YEAR = 1900;

/** 十二个「节」，下标 + 1 即所在的公历月。节决定月柱，立春还决定年柱。 */
export const JIE_NAMES = [
  "小寒", // 1 月
  "立春", // 2 月
  "惊蛰", // 3 月
  "清明", // 4 月
  "立夏", // 5 月
  "芒种", // 6 月
  "小暑", // 7 月
  "立秋", // 8 月
  "白露", // 9 月
  "寒露", // 10 月
  "立冬", // 11 月
  "大雪", // 12 月
] as const;

export const LICHUN = "立春";

/** 只知年月时，月内的参照日。 */
export const YEAR_MONTH_REFERENCE_DAY = 15;

/**
 * 没有时柱，下面这些断语键不可输出结论。键名由本引擎定义，解读层（species/<id>/rules）按键屏蔽。
 */
export const MASKED_KEYS: readonly string[] = [
  "hour.pillar",
  "hour.tenGod",
  "hour.nayin",
  "hour.relations",
  "stage.lateLife",
  "palace.offspring",
];

export const NATAL_KEYS: readonly NatalPillarKey[] = ["year", "month", "day"];

/** 关系标记的输出顺序（同一对地支有多种关系时，按此顺序排列）。 */
export const RELATION_ORDER: readonly RelationType[] = ["冲", "合", "刑", "害", "破"];

type BranchPair = readonly [string, string];

/** 六冲 */
export const CLASH_PAIRS: readonly BranchPair[] = [
  ["子", "午"],
  ["丑", "未"],
  ["寅", "申"],
  ["卯", "酉"],
  ["辰", "戌"],
  ["巳", "亥"],
];

/** 六合 */
export const COMBINE_PAIRS: readonly BranchPair[] = [
  ["子", "丑"],
  ["寅", "亥"],
  ["卯", "戌"],
  ["辰", "酉"],
  ["巳", "申"],
  ["午", "未"],
];

/** 刑：寅巳申（无恩）、丑未戌（恃势）、子卯（无礼），三刑组内任意两支成对计。 */
export const PUNISH_PAIRS: readonly BranchPair[] = [
  ["寅", "巳"],
  ["巳", "申"],
  ["申", "寅"],
  ["丑", "未"],
  ["未", "戌"],
  ["戌", "丑"],
  ["子", "卯"],
];

/** 自刑：同一地支相遇才成立。 */
export const SELF_PUNISH_BRANCHES: readonly string[] = ["辰", "午", "酉", "亥"];

/** 六害 */
export const HARM_PAIRS: readonly BranchPair[] = [
  ["子", "未"],
  ["丑", "午"],
  ["寅", "巳"],
  ["卯", "辰"],
  ["申", "亥"],
  ["酉", "戌"],
];

/** 六破 */
export const BREAK_PAIRS: readonly BranchPair[] = [
  ["子", "酉"],
  ["丑", "辰"],
  ["寅", "亥"],
  ["卯", "午"],
  ["巳", "申"],
  ["未", "戌"],
];
