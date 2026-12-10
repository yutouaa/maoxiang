import {
  BREAK_PAIRS,
  CLASH_PAIRS,
  COMBINE_PAIRS,
  HARM_PAIRS,
  NATAL_KEYS,
  PUNISH_PAIRS,
  SELF_PUNISH_BRANCHES,
} from "./tables";
import type { NatalPillarKey, Relation, RelationType } from "./types";

type BranchPair = readonly [string, string];

function inPairs(pairs: readonly BranchPair[], a: string, b: string): boolean {
  return pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

/** 两个地支之间成立的关系类型，按 冲、合、刑、害、破 的顺序。 */
export function branchRelations(a: string, b: string): RelationType[] {
  const found: RelationType[] = [];
  if (inPairs(CLASH_PAIRS, a, b)) found.push("冲");
  if (inPairs(COMBINE_PAIRS, a, b)) found.push("合");
  if (inPairs(PUNISH_PAIRS, a, b) || (a === b && SELF_PUNISH_BRANCHES.includes(a))) found.push("刑");
  if (inPairs(HARM_PAIRS, a, b)) found.push("害");
  if (inPairs(BREAK_PAIRS, a, b)) found.push("破");
  return found;
}

/**
 * 流年或流月的地支与命局三柱地支之间的关系标记（只有标记，没有文案）。
 * 顺序：年柱、月柱、日柱，同一柱内按 冲、合、刑、害、破。
 */
export function relationsAgainstNatal(
  flowBranch: string,
  natalBranches: Record<NatalPillarKey, string>,
): Relation[] {
  const out: Relation[] = [];
  for (const key of NATAL_KEYS) {
    for (const type of branchRelations(flowBranch, natalBranches[key])) {
      out.push({ type, with: key });
    }
  }
  return out;
}
