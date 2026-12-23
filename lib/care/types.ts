// 相处小建议的数据形状。不带 zod，浏览器端可以引。
import type { Element } from "@/lib/contracts";

export const SEASONS = ["春", "夏", "秋", "冬"] as const;
export type Season = (typeof SEASONS)[number];

export interface CareData {
  copy: {
    title: string;
    /** 标题前的朱印，一个字 */
    seal: string;
    /** 带 {stem} 与 {element} */
    stem: string;
    /** 带 {tenGod} */
    month: string;
    /** 带 {season} */
    season: string;
    note: string;
  };
  /** 日主五行那几条按哪些场景分，也是显示顺序 */
  scenes: string[];
  stems: Record<string, string>;
  elements: Record<Element, Record<string, string>>;
  tenGods: Record<string, string>;
  seasons: Record<Season, string>;
  /** 看得见的特征：排在前面的优先 */
  features: { feature: string; value: string; label: string; text: string }[];
}

export interface CarePick {
  /** 日干画像，如「日主甲木」加一句话 */
  portrait: { label: string; text: string };
  tips: { label: string; text: string }[];
}
