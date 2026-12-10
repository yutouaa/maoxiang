/**
 * 排盘引擎的输入输出类型。
 *
 * 这些类型照抄《线程任务书 v2》附录 A 的契约草案。`lib/contracts` 冻结（contracts-v1）后，
 * 应改为从那里 re-export，本文件只保留引擎内部类型（Clock、ChartInput 等）。
 */

export type Element = "木" | "火" | "土" | "金" | "水";

export type BirthMode = "exact" | "year_month" | "adoption";

export interface YmdDate {
  year: number;
  month: number;
  day: number;
}

export type Birth =
  | ({ mode: "exact" } & YmdDate)
  /** 只知年月；日柱用到家日代用 */
  | { mode: "year_month"; year: number; month: number; adoption: YmdDate }
  /** 三柱都按到家日 */
  | ({ mode: "adoption" } & YmdDate);

/** 引擎只读 species 与 birth，其余字段（名字、性别）与排盘无关。 */
export interface ChartInput {
  species: string;
  birth: Birth;
}

export type PillarSource = "birth" | "adoption" | "substitute";
export type Confidence = "high" | "medium" | "low";

export interface Pillar {
  /** 如「甲辰」 */
  ganzhi: string;
  stem: string;
  branch: string;
  stemElement: Element;
  branchElement: Element;
  /** 对日主；日柱本身为 null */
  tenGod: string | null;
  nayin: string;
  source: PillarSource;
  confidence: Confidence;
  note?: string;
}

export type SeasonState = "旺" | "相" | "休" | "囚" | "死";

export interface DayMaster {
  stem: string;
  element: Element;
  yinYang: "yin" | "yang";
  seasonState: SeasonState;
}

export interface Boundary {
  /** 输入日期当天是否有「节」交接（只数十二节，不数中气） */
  jieDay: boolean;
  term?: string;
  /** 交节时刻，ISO 8601，固定 +08:00 */
  termTime?: string;
  assumption: "noon";
}

export type RelationType = "冲" | "合" | "刑" | "害" | "破";
export type NatalPillarKey = "year" | "month" | "day";

export interface Relation {
  type: RelationType;
  with: NatalPillarKey;
}

export interface FlowItem {
  ganzhi: string;
  tenGod: string;
  relations: Relation[];
  /** 本周期开始的交节日，YYYY-MM-DD（Asia/Shanghai） */
  from: string;
  /** 下一个周期开始的交节日（不含），YYYY-MM-DD（Asia/Shanghai） */
  to: string;
}

export interface ChartFlow {
  /** 取流年流月所用的时刻，ISO 8601，固定 +08:00 */
  asOf: string;
  year: FlowItem;
  month: FlowItem;
}

export interface ChartJSON {
  schemaVersion: 1;
  species: string;
  engine: { name: "tyme4ts"; version: string };
  mode: BirthMode;
  pillars: { year: Pillar; month: Pillar; day: Pillar; hour: null };
  dayMaster: DayMaster;
  elements: Record<Element, number>;
  boundary: Boundary;
  flow: ChartFlow;
  /** 因无时柱而屏蔽的断语键 */
  masked: string[];
  warnings: string[];
}

/** 时钟由调用方注入；引擎内部不读系统时间。 */
export interface Clock {
  now(): Date;
}
