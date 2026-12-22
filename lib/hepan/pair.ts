// 两只合盘：纯函数，同样的两张盘永远得同样的结果。
// 合冲看年支，年支没有关系再看日支；谁让着谁看两个日主的五行。古籍里没有这类条文，页面上一律标「推演」。
import { branchRelations } from "@/lib/chart/relations";
import { fill } from "@/lib/quiz/fill";
import { generates, overcomes } from "./elements";
import type { HepanData, HepanPet, PairResult, PillarName, RelationKey } from "./types";

const PILLARS: readonly PillarName[] = ["year", "day"];

function findRelation(a: HepanPet, b: HepanPet): { relation: RelationKey; pillar: PillarName | null; pair: string } {
  for (const pillar of PILLARS) {
    const x = a.chart.pillars[pillar].branch;
    const y = b.chart.pillars[pillar].branch;
    const [relation] = branchRelations(x, y);
    if (relation) return { relation, pillar, pair: `${x}${y}` };
  }
  return { relation: "none", pillar: null, pair: "" };
}

/** 谁让着谁：被克的让着克它的，生对方的让着被生的，同五行不分高下。 */
function yielding(data: HepanData, a: HepanPet, b: HepanPet): PairResult["yielding"] {
  const x = a.chart.dayMaster.element;
  const y = b.chart.dayMaster.element;
  const elements: PairResult["yielding"]["elements"] = [x, y];
  const give = (first: HepanPet, second: HepanPet) => ({
    text: fill(data.yields.template, { first: first.name, second: second.name }),
    first: first.id,
    elements,
  });
  if (overcomes(x, y) || generates(y, x)) return give(b, a);
  if (overcomes(y, x) || generates(x, y)) return give(a, b);
  return { text: data.yields.same, first: null, elements };
}

function social(data: HepanData, a: HepanPet, b: HepanPet): string | null {
  if (a.socialSide == null || b.socialSide == null) return null;
  if (a.socialSide !== b.socialSide) return data.social.mixed;
  return a.socialSide === 0 ? data.social.bothFirst : data.social.bothSecond;
}

export function pairPets(data: HepanData, a: HepanPet, b: HepanPet): PairResult {
  const found = findRelation(a, b);
  const words = data.relations[found.relation];
  return {
    ...found,
    title: words.title,
    comment: fill(words.comment, { pillar: found.pillar ? data.pillarNames[found.pillar] : "", pair: found.pair }),
    yielding: yielding(data, a, b),
    social: social(data, a, b),
    rough: [a, b].some((pet) => pet.chart.pillars.day.confidence === "low"),
  };
}
