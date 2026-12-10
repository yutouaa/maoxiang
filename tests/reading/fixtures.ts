// 测试用的盘面与输入。盘面是手写的示例（结构与契约一致，干支与十神自洽即可，不代表排盘引擎的输出）。
import { loadLoreMatcher, type LoreHitDetail, type ObservedFeature } from "../../lib/lore";
import {
  loadPhrases,
  loadPrompts,
  type ChartFacts,
  type ComposeDeps,
  type ReadingInputs,
} from "../../lib/reading";
import { ROOT, SPECIES } from "../lore/helpers";

export function makeChart(overrides: Partial<ChartFacts> = {}): ChartFacts {
  return {
    mode: "exact",
    pillars: {
      year: {
        ganzhi: "甲辰", stem: "甲", branch: "辰", stemElement: "木", branchElement: "土",
        tenGod: "偏印", nayin: "覆灯火", source: "birth", confidence: "high",
      },
      month: {
        ganzhi: "丙寅", stem: "丙", branch: "寅", stemElement: "火", branchElement: "木",
        tenGod: "食神", nayin: "炉中火", source: "birth", confidence: "high",
      },
      day: {
        ganzhi: "戊午", stem: "戊", branch: "午", stemElement: "土", branchElement: "火",
        tenGod: null, nayin: "天上火", source: "birth", confidence: "high",
      },
    },
    dayMaster: { stem: "戊", element: "土", yinYang: "yang", seasonState: "相" },
    elements: { 木: 2, 火: 3, 土: 2, 金: 0, 水: 0 },
    boundary: { jieDay: false },
    flow: {
      asOf: "2026-12-10",
      year: {
        ganzhi: "丙午", tenGod: "偏印",
        relations: [{ type: "合", with: "month" }],
        from: "2026-02-04", to: "2027-02-04",
      },
      month: {
        ganzhi: "庚子", tenGod: "食神",
        relations: [{ type: "冲", with: "day" }],
        from: "2026-12-07", to: "2027-01-05",
      },
    },
    ...overrides,
  };
}

export const obs = (...pairs: [string, string][]): ObservedFeature[] =>
  pairs.map(([feature, value]) => ({ feature, value, confidence: 0.9, source: "model" as const }));

export function deps(): ComposeDeps {
  const matcher = loadLoreMatcher(SPECIES, { root: ROOT, config: { showUndecided: false } });
  return {
    prompts: loadPrompts(SPECIES, ROOT),
    phrases: loadPhrases(SPECIES, ROOT),
    faces: { vocab: matcher.vocab, minConfidence: matcher.model.config.minConfidence },
  };
}

export function makeInputs(
  features: ObservedFeature[],
  chart: ChartFacts = makeChart(),
  extra: Partial<ReadingInputs> = {},
): ReadingInputs {
  const matcher = loadLoreMatcher(SPECIES, { root: ROOT, config: { showUndecided: false } });
  const hits: LoreHitDetail[] = matcher.match(features);
  return { pet: { name: "雪团", sex: "female" }, chart, features, hits, ...extra };
}
