// 按盘面和面相挑相处小建议：纯函数，不调模型，浏览器端也用（不引 zod）。
import type { ChartJSON, FeaturesJSON } from "@/lib/contracts";
import { fill } from "@/lib/quiz/fill";
import { SEASONS, type CareData, type CarePick, type Season } from "./types";

/** 从寅月起三个月一季 */
const MONTH_BRANCHES = "寅卯辰巳午未申酉戌亥子丑";
/** 特征那几条最多给几句 */
const MAX_FEATURE_TIPS = 2;
/** 低于它的识别结果在芯片上标「待核对」，不拿来给建议 */
const MIN_CONFIDENCE = 0.6;

export function seasonOf(monthGanzhi: string): Season {
  return SEASONS[Math.floor(MONTH_BRANCHES.indexOf(monthGanzhi[1]) / 3)];
}

export function pickCare(data: CareData, chart: ChartJSON, features: FeaturesJSON | null): CarePick {
  const { stem, element } = chart.dayMaster;
  const { tenGod, ganzhi } = chart.flow.month;
  const season = seasonOf(ganzhi);
  const seen = new Set(
    (features?.features ?? []).filter((f) => f.source === "user" || f.confidence >= MIN_CONFIDENCE).map((f) => `${f.feature}:${f.value}`),
  );
  return {
    portrait: { label: fill(data.copy.stem, { stem, element }), text: data.stems[stem] },
    tips: [
      ...data.scenes.map((scene) => ({ label: scene, text: data.elements[element][scene] })),
      { label: fill(data.copy.month, { tenGod }), text: data.tenGods[tenGod] },
      { label: fill(data.copy.season, { season }), text: data.seasons[season] },
      ...data.features
        .filter((f) => seen.has(`${f.feature}:${f.value}`))
        .slice(0, MAX_FEATURE_TIPS)
        .map(({ label, text }) => ({ label, text })),
    ],
  };
}
