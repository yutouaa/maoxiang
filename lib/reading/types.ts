// 解读模块的输入类型。
//
// 说明：契约（lib/contracts）由 T1 维护。盘面（ChartJSON）与特征（FeaturesJSON）这里只声明
// 解读用到的那一部分字段，与契约草案（附录 A）和 T3 的实现逐字段一致；契约冻结后，
// 完整的 ChartJSON 可以直接赋给这里的 ChartFacts。

import type { LoreHitDetail, ObservedFeature } from "../lore";

export type ReadingSectionKey = "overview" | "face" | "year" | "month";
export const READING_SECTIONS: readonly ReadingSectionKey[] = ["overview", "face", "year", "month"];

export type Tone = "classical" | "plain";
export type PetSex = "male" | "female" | "unknown";

export interface PillarFacts {
  ganzhi: string;
  stem: string;
  branch: string;
  stemElement: string;
  branchElement: string;
  /** 对日主；日柱本身为 null */
  tenGod: string | null;
  nayin: string;
  source: "birth" | "adoption" | "substitute";
  confidence: "high" | "medium" | "low";
  note?: string;
}

export interface FlowFacts {
  ganzhi: string;
  tenGod: string;
  relations: { type: string; with: "year" | "month" | "day" }[];
  from: string;
  to: string;
}

/** 契约的盘面带 hour: null（没有时柱），所以遍历三柱时按名字取，不要对 pillars 用 Object.values。 */
export function pillarsOf(chart: { pillars: { year: PillarFacts; month: PillarFacts; day: PillarFacts } }): PillarFacts[] {
  return [chart.pillars.year, chart.pillars.month, chart.pillars.day];
}

export interface ChartFacts {
  mode: "exact" | "year_month" | "adoption";
  pillars: { year: PillarFacts; month: PillarFacts; day: PillarFacts };
  dayMaster: { stem: string; element: string; yinYang: "yin" | "yang"; seasonState: string };
  elements: Record<string, number>;
  boundary?: { jieDay: boolean; term?: string; termTime?: string };
  /** asOf 取 YYYY-MM-DD，只用它的年份。 */
  flow: { asOf: string; year: FlowFacts; month: FlowFacts };
  warnings?: string[];
}

export interface PetContext {
  name: string;
  sex: PetSex;
}

/** 一次解读的全部输入（写作器从契约的 ReadingContext 整理而来）。 */
export interface ReadingInputs {
  pet: PetContext;
  chart: ChartFacts;
  /** 用户确认后的特征（FeaturesJSON.features）。 */
  features: readonly ObservedFeature[];
  /** matchLore 的结果。 */
  hits: readonly LoreHitDetail[];
  tone?: Tone;
}

export interface ChatMessage {
  role: "system" | "user";
  content: string;
}

/** 本次解读允许出现的专有名词。后置校验以它为准：全集里的词，不在这里就是编造。 */
export interface Whitelist {
  ganzhi: ReadonlySet<string>;
  nayin: ReadonlySet<string>;
  tenGods: ReadonlySet<string>;
  elements: ReadonlySet<string>;
  /** 观察到的特征取值（含别名）。 */
  featureTerms: ReadonlySet<string>;
  /** 强命中条文的雅号。 */
  titles: ReadonlySet<string>;
  books: ReadonlySet<string>;
  /** 旺相休囚死的显示标签。 */
  stateLabels: ReadonlySet<string>;
  /** 流年的年份数字。 */
  years: ReadonlySet<string>;
}

export interface CitationSource {
  id: string;
  quote: string;
  book: string;
  layer: string;
}
