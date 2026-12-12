import type { CSSProperties } from "react";
import type { ChartJSON, FlowItem } from "@/lib/contracts";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import Card from "../ui/Card";
import { formatDate } from "./format";

type FlowCopy = SpeciesCopy["result"]["flow"];

function FlowCard({ label, item, copy, index }: { label: string; item: FlowItem; copy: FlowCopy; index: number }) {
  return (
    <div className="reveal rounded-sm border border-(--color-line) bg-ink-3 p-4" style={{ "--i": index + 4 } as CSSProperties}>
      <h3 className="text-sm tracking-[0.2em] text-gold">{label}</h3>
      <p className="font-kai mt-2 text-3xl text-paper">{item.ganzhi}</p>
      <p className="mt-1 text-sm">
        <span className="text-paper-dim">{copy.tenGodLabel}</span>
        {item.tenGod}
      </p>
      <p className="mt-1 text-xs leading-6 text-paper-dim">{fill(copy.range, { from: formatDate(item.from), to: formatDate(item.to) })}</p>
      <p className="mt-2 text-sm leading-7">
        {item.relations.length === 0
          ? copy.none
          : item.relations
              .map((r) => fill(copy.relationText, { pillar: copy.pillarWith[r.with], relation: copy.relationTypes[r.type] }))
              .join("；")}
      </p>
    </div>
  );
}

/** 流年、流月两张卡：干支、对日主的十神、起止日、与原局三柱的冲合刑害（只显示键对应的文字，文案由短语库在解读里给） */
export default function FlowCards({ chart, copy }: { chart: ChartJSON; copy: FlowCopy }) {
  return (
    <Card id="flow" title={copy.title}>
      <div className="grid gap-3 min-[30rem]:grid-cols-2">
        <FlowCard label={copy.year} item={chart.flow.year} copy={copy} index={0} />
        <FlowCard label={copy.month} item={chart.flow.month} copy={copy} index={1} />
      </div>
      <p className="mt-3 text-xs leading-6 text-paper-dim">{copy.note}</p>
    </Card>
  );
}
