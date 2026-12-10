import { toShanghai } from "./clock";
import { countElements, describeDayMaster, splitGanzhi, tenGodOf } from "./facts";
import { computeFlow } from "./flow";
import { type PillarMeta, planPillars } from "./pillars";
import { ENGINE_NAME, ENGINE_VERSION, MASKED_KEYS } from "./tables";
import type { ChartJSON, Clock, PetInput, Pillar } from "./types";
import { validatePetInput } from "./validate";

function buildPillar(ganzhi: string, dayStem: string | null, meta: PillarMeta): Pillar {
  const parts = splitGanzhi(ganzhi);
  const pillar: Pillar = {
    ganzhi,
    stem: parts.stem,
    branch: parts.branch,
    stemElement: parts.stemElement,
    branchElement: parts.branchElement,
    tenGod: dayStem === null ? null : tenGodOf(dayStem, parts.stem),
    nayin: parts.nayin,
    source: meta.source,
    confidence: meta.confidence,
  };
  if (meta.note !== undefined) pillar.note = meta.note;
  return pillar;
}

/**
 * 生日到命盘。纯函数：同样的输入与时钟，输出逐字节一致。
 * 输入不合法时抛出 ChartInputError（message 为中文，可直接展示）。
 */
export function computeChart(input: PetInput, clock: Clock): ChartJSON {
  // 只调用一次 clock.now()：校验与排盘用同一个「现在」，不会在午夜前后各取一次而前后不一致
  const now = clock.now();
  const today = toShanghai(now);
  validatePetInput(input, now);

  const plan = planPillars(input.birth, today);
  const dayStem = splitGanzhi(plan.ganzhi.day).stem;

  const pillars = {
    year: buildPillar(plan.ganzhi.year, dayStem, plan.meta.year),
    month: buildPillar(plan.ganzhi.month, dayStem, plan.meta.month),
    day: buildPillar(plan.ganzhi.day, null, plan.meta.day),
    hour: null,
  } as const;
  const dayMaster = describeDayMaster(plan.ganzhi.day, plan.ganzhi.month);

  return {
    schemaVersion: 1,
    species: input.species,
    engine: { name: ENGINE_NAME, version: ENGINE_VERSION },
    mode: plan.mode,
    pillars,
    dayMaster,
    elements: countElements([plan.ganzhi.year, plan.ganzhi.month, plan.ganzhi.day]),
    boundary: plan.boundary,
    flow: computeFlow({ pillars, dayMaster }, { now: () => now }),
    masked: [...MASKED_KEYS],
    warnings: plan.warnings,
  };
}
