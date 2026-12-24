// 用户改正识别结果的匿名计数：只记「特征、模型认的值、改成的值」各多少次，用来看哪里认得不准。
// 取值都来自物种的特征词表（保存前已校验），不含任何结果编号、设备或账号信息。
import type { FeaturesJSON } from "@/lib/contracts";

export interface FeatureEdit {
  feature: string;
  /** 模型认的值；空串表示模型没认出这一项、用户补上 */
  from: string;
  /** 改成的值；空串表示用户去掉了这一项；多选特征用「+」连接 */
  to: string;
}

type Item = FeaturesJSON["features"][number];

/**
 * 一次给同一个特征添上这么多个取值以上的不记：改正识别用不着勾这么多，记下来也看不出是哪里认错，
 * 而取值的组合数随个数翻倍，照单全记，计数表会越长越大。
 */
const MAX_ADDED = 3;

/**
 * 这次保存相对上一次的改动里，算得上「纠正模型」的部分。
 * ran 为假（没传照片、纯手选）时什么都不记：没有模型结果就谈不上纠正。
 */
export function modelCorrections(before: readonly Item[], after: readonly { feature: string; value: string }[], ran: boolean): FeatureEdit[] {
  if (!ran) return [];
  const out: FeatureEdit[] = [];
  for (const feature of new Set([...before, ...after].map((f) => f.feature))) {
    const prev = before.filter((f) => f.feature === feature);
    const next = after.filter((f) => f.feature === feature).map((f) => f.value);
    const added = next.filter((v) => !prev.some((p) => p.value === v)).sort();
    if (added.length > MAX_ADDED) continue;
    const removed = prev.filter((p) => p.source === "model" && !next.includes(p.value));
    for (const p of removed) out.push({ feature, from: p.value, to: added.join("+") });
    if (prev.length === 0 && added.length > 0) out.push({ feature, from: "", to: added.join("+") });
  }
  return out;
}
