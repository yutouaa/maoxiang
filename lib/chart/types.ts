/**
 * 排盘引擎的类型。输入输出类型全部来自 `lib/contracts`（契约 v1），这里只是起别名，方便引擎内部使用；
 * 引擎自己的类型（时钟之外的内部结构）定义在各模块里。
 */
import type { BRANCHES, Birth, ChartJSON, Clock, Element, FlowItem, PetInput, STEMS, TenGod } from "../contracts";

export type { Birth, ChartJSON, Clock, Element, FlowItem, PetInput, TenGod };

export type Stem = (typeof STEMS)[number];
export type Branch = (typeof BRANCHES)[number];

export type BirthMode = ChartJSON["mode"];
export type Pillar = ChartJSON["pillars"]["year"];
export type PillarSource = Pillar["source"];
export type Confidence = Pillar["confidence"];
export type DayMaster = ChartJSON["dayMaster"];
export type SeasonState = DayMaster["seasonState"];
export type Boundary = ChartJSON["boundary"];
export type ChartFlow = ChartJSON["flow"];
export type Relation = FlowItem["relations"][number];
export type RelationType = Relation["type"];
export type NatalPillarKey = Relation["with"];

export interface YmdDate {
  year: number;
  month: number;
  day: number;
}
