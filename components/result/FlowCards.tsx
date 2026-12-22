import { memo } from "react";
import type { ChartJSON, FlowItem } from "@/lib/contracts";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import Card from "../ui/Card";
import { formatDate } from "./format";

type FlowCopy = SpeciesCopy["result"]["flow"];

/** 一格：不再套第二层带框的小卡（卡里套卡，边框与圆角和外层一模一样）；靠分隔线隔开，字重与字号区分层级 */
function FlowCell({ label, item, copy }: { label: string; item: FlowItem; copy: FlowCopy }) {
  return (
    <div className="min-w-0 py-5 first:pt-0 last:pb-0 min-[30rem]:px-5 min-[30rem]:py-0 min-[30rem]:first:pl-0 min-[30rem]:last:pr-0">
      <h3 className="text-base tracking-[0.1em] text-paper-dim">{label}</h3>
      <p className="font-song mt-1 text-[2.5rem] leading-tight font-bold tracking-[0.06em] text-gold">{item.ganzhi}</p>
      <p className="mt-2">
        <span className="text-paper-dim">{copy.tenGodLabel}</span>
        {item.tenGod}
      </p>
      <p className="mt-1 text-xs leading-6 text-balance text-paper-dim">{fill(copy.range, { from: formatDate(item.from), to: formatDate(item.to) })}</p>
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

/**
 * 流年、流月：干支、对日主的十神、起止日、与原局三柱的冲合刑害（只显示键对应的文字，文案由短语库在解读里给）。
 * 两格并排（窄屏上下叠），中间一条金线；外层 Card 已经是整块的入场，格子自己不再各浮一次。
 * memo 理由同 ChartPanel：解读流式输出时不随每段文字重渲染。
 */
export default memo(function FlowCards({ chart, copy }: { chart: ChartJSON; copy: FlowCopy }) {
  return (
    <Card id="flow" seal="运" title={copy.title}>
      <div className="grid divide-y divide-(--color-line) min-[30rem]:grid-cols-2 min-[30rem]:divide-x min-[30rem]:divide-y-0">
        <FlowCell label={copy.year} item={chart.flow.year} copy={copy} />
        <FlowCell label={copy.month} item={chart.flow.month} copy={copy} />
      </div>
      <p className="mt-4 border-t border-(--color-line) pt-3 text-xs leading-6 text-paper-dim">{copy.note}</p>
    </Card>
  );
});
