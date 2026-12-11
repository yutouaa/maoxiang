// 校验器测试的公共部分：几组固定的盘面与特征，以及「按节校验一段文字」的小函数。
import { loadLoreMatcher } from "../../lib/lore";
import {
  composeSection,
  loadCritic,
  planReading,
  type CriticResult,
  type ComposeDeps,
  type ReadingInputs,
  type ReadingSectionKey,
} from "../../lib/reading";
import { ROOT, SPECIES } from "../lore/helpers";
import { deps, makeInputs, obs } from "./fixtures";

export const critic = loadCritic(SPECIES, ROOT);
export const composeDeps: ComposeDeps = deps();

/** 固定的五组场景：毛色、眼色、尾色等不同，命中的条文强弱也不同。 */
export const SCENARIOS = {
  white: obs(["毛色", "纯白"], ["尾色", "黑"], ["眼色", "金"]),
  yellow: obs(["毛色", "纯黄"], ["眼色", "金"], ["尾", "长"]),
  tort: obs(["毛色", "三色"], ["眼色", "银"]),
  bw: obs(["毛色", "黑白"], ["额纹", "拦截纹"], ["四蹄色", "白"]),
  tiger: obs(["毛色", "纯貍"], ["斑纹", "虎纹"], ["头面形", "圆"]),
  none: [],
} as const;
export type ScenarioName = keyof typeof SCENARIOS;

const inputsCache = new Map<ScenarioName, ReadingInputs>();
export function inputsOf(name: ScenarioName): ReadingInputs {
  let v = inputsCache.get(name);
  if (!v) {
    v = makeInputs([...SCENARIOS[name]]);
    inputsCache.set(name, v);
  }
  return v;
}

export function quoteOf(name: ScenarioName, id: string): string {
  const hit = inputsOf(name).hits.find((h) => h.entryId === id);
  if (!hit) throw new Error(`场景 ${name} 没有命中 ${id}`);
  return hit.quote;
}

/** 以和生产一致的方式校验：可引条文与目标字数都取自 composeSection。 */
export function runCritic(
  scenario: ScenarioName,
  key: ReadingSectionKey,
  text: string,
  extra: { partial?: boolean; inputs?: ReadingInputs } = {},
): CriticResult {
  const inputs = extra.inputs ?? inputsOf(scenario);
  const plan = planReading(inputs, composeDeps);
  const prompt = composeSection(key, inputs, plan, composeDeps);
  return critic.check({
    key,
    text,
    chars: prompt.chars,
    inputs,
    plan,
    allowed: prompt.material.allowed,
    partial: extra.partial,
  });
}

export const rulesOf = (r: CriticResult): string[] => [...new Set(r.violations.map((v) => v.rule))];
