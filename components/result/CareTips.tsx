import { memo } from "react";
import { pickCare } from "@/lib/care/pick";
import type { CareData } from "@/lib/care/types";
import type { ChartJSON, FeaturesJSON } from "@/lib/contracts";
import Card from "../ui/Card";

/** 相处小建议：人工写的短库按盘面和面相挑，不等解读。memo 理由同 ChartPanel：解读流式输出时不跟着重渲染 */
export default memo(function CareTips({ data, chart, features }: { data: CareData; chart: ChartJSON; features: FeaturesJSON | null }) {
  const { portrait, tips } = pickCare(data, chart, features);
  return (
    <Card id="care" seal={data.copy.seal} title={data.copy.title}>
      <p className="leading-8">
        <span className="text-gold">{portrait.label}</span>，{portrait.text}
      </p>
      <dl className="mt-4 divide-y divide-(--color-line)">
        {tips.map((tip) => (
          <div key={tip.label} className="grid grid-cols-[4.5rem_1fr] gap-x-3 py-3">
            <dt className="leading-7 text-paper-dim">{tip.label}</dt>
            <dd className="leading-7 text-pretty">{tip.text}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 border-t border-(--color-line) pt-3 text-xs leading-6 text-paper-dim">{data.copy.note}</p>
    </Card>
  );
});
