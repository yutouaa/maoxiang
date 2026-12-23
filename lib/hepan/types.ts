// 合盘与座次的类型。文案和题目来自种类目录下的 hepan.json，代码里不写任何一句。
import type { ChartJSON, Element } from "@/lib/contracts";
import type { RelationType } from "@/lib/chart/types";

export type PillarName = "year" | "day";
export type RelationKey = RelationType | "none";

/** 页面与图上的固定文字 */
export const HEPAN_COPY_KEYS = [
  "title", "intro", "brand", "pairTab", "seatsTab", "seatsTitle", "pairPick", "seatsPick", "needMore", "addPet", "loading", "petSection",
  "coatLabel", "photoLabel", "photoHint", "storedPhoto", "cutting", "submitPair", "submitSeats", "generating", "failed", "missing",
  "unanswered", "retry", "save", "share", "again", "and", "yieldLabel", "socialLabel", "noRelationMark", "noRelationNote", "stampTop",
  "pairScan", "seatsScan", "pairNote", "seatsNote", "rough", "pairAlt", "seatsAlt", "homeEntry", "homeNote", "fallbackName",
] as const;
export type HepanCopy = Record<(typeof HEPAN_COPY_KEYS)[number], string>;

export interface HepanData {
  schemaVersion: 1;
  species: string;
  copy: HepanCopy;
  pillarNames: Record<PillarName, string>;
  relations: Record<RelationKey, { title: string; comment: string }>;
  yields: {
    same: string;
    /** `{first}` 是让的那只，`{second}` 是被让的那只 */
    template: string;
  };
  /** 两只都做过测试时的相处点评；键按两只在社交维度上的两端分 */
  social: { bothFirst: string; mixed: string; bothSecond: string };
  seats: {
    titles: { first: string; last: string; middle: string[] };
    /** 每题第一个选项都是「更像当家的」那一个 */
    questions: { text: string; options: [string, string] }[];
  };
}

/** 参与合盘的一只：名字、盘面，做过测试的再带上社交维度落在哪一端。 */
export interface HepanPet {
  id: string;
  name: string;
  chart: Pick<ChartJSON, "pillars" | "dayMaster">;
  socialSide?: 0 | 1 | null;
}

export interface PairResult {
  relation: RelationKey;
  /** 关系是按哪一柱算出来的；没有任何关系时为 null */
  pillar: PillarName | null;
  /** 两个地支，如「子丑」；没有关系时是空串 */
  pair: string;
  title: string;
  comment: string;
  yielding: { text: string; first: string | null; elements: [Element, Element] };
  social: string | null;
  /** 有一只的日柱是代用的（只知道出生年月），和日柱有关的结论只能参考 */
  rough: boolean;
}

export interface Seat {
  id: string;
  name: string;
  score: number;
  title: string;
}
