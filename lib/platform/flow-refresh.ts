/**
 * 流年流月是起盘那一刻算的，记录却能留半年：读的时候按现在重算，过了节气、过了立春，就不能还叫「本月」「今年」。
 * 解读里对应的两节同样过期，换成不调模型的规则版文字；总评与面相与时间无关，原样保留。
 */
import type { ChartJSON, ReadingJSON } from "@/lib/contracts";

export interface FlowChange {
  year: boolean;
  month: boolean;
}

/** 按起始交节日比较：干支五年一轮，起始日不会重。 */
export function flowChange(before: ChartJSON["flow"], after: ChartJSON["flow"]): FlowChange {
  return { year: before.year.from !== after.year.from, month: before.month.from !== after.month.from };
}

export const hasChange = (c: FlowChange): boolean => c.year || c.month;

const NOTE: Record<keyof FlowChange, string> = {
  year: "立春已过，本节按现在的流年重新推演。",
  month: "节气已换，本节按现在的流月重新推演。",
};

/** 把 reading 里过期的「今年」「本月」换成 fresh（按现在的盘面生成的规则版）里的同名节，节首注明重推过。 */
export function replaceFlowSections(reading: ReadingJSON, fresh: ReadingJSON, change: FlowChange): ReadingJSON {
  const sections = reading.sections.map((section) => {
    if (section.key !== "year" && section.key !== "month") return section;
    if (!change[section.key]) return section;
    const next = fresh.sections.find((s) => s.key === section.key);
    if (!next) return section;
    return { ...next, blocks: [{ text: NOTE[section.key], basis: "derived" as const, citeIds: [] }, ...next.blocks] };
  });
  return { ...reading, sections };
}
