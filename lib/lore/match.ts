import { normalizeObserved } from "./vocab";
import type { ConditionGroup, EntryModel, MatchModel } from "./model";
import type { LoreHitDetail, ObservedFeature, UnmatchedReason } from "./types";

export interface MatchOptions {
  max?: number;
  maxWeak?: number;
  minWeakRatio?: number;
  minConfidence?: number;
}

type GroupState = "met" | "met_partial" | "unknown" | "unverifiable" | "contradicted";

function evaluateGroup(group: ConditionGroup, observed: Map<string, Set<string>>): GroupState {
  if (!group.verifiable) return "unverifiable";
  const seen = observed.get(group.feature);
  if (!seen || seen.size === 0) return "unknown";
  for (const v of seen) {
    if (group.atoms.has(v)) return group.partial ? "met_partial" : "met";
  }
  return "contradicted";
}

interface Candidate {
  em: EntryModel;
  strength: "full" | "partial";
  matched: { feature: string; value: string }[];
  unmatched: LoreHitDetail["unmatched"];
  ratio: number;
  /** 条件越窄（可选取值越少）越具体，排名靠前。 */
  breadth: number;
}

function evaluateEntry(em: EntryModel, observed: Map<string, Set<string>>, minWeakRatio: number): Candidate | null {
  const matched: Candidate["matched"] = [];
  const unmatched: LoreHitDetail["unmatched"] = [];
  let metCount = 0;
  let allClean = true;

  for (const g of em.groups) {
    const state = evaluateGroup(g, observed);
    // 已观察到、且与古籍条件相反：这条不适用，整条排除。
    if (state === "contradicted") return null;
    if (state === "met" || state === "met_partial") {
      metCount += 1;
      const seen = observed.get(g.feature)!;
      for (const v of seen) if (g.atoms.has(v)) matched.push({ feature: g.feature, value: v });
    }
    if (state !== "met") allClean = false;
    if (state !== "met") {
      const reason: UnmatchedReason =
        state === "met_partial" ? "partial" : state === "unverifiable" ? "unverifiable" : "unobserved";
      for (const r of g.raw) unmatched.push({ feature: r.feature, value: r.value, reason });
    }
  }

  if (metCount === 0) return null;
  const ratio = metCount / em.groups.length;
  const breadth = em.groups.reduce((n, g) => n + g.atoms.size, 0);
  if (allClean) return { em, strength: "full", matched, unmatched, ratio, breadth };
  if (ratio < minWeakRatio) return null;
  return { em, strength: "partial", matched, unmatched, ratio, breadth };
}

function evaluateAll(model: MatchModel, observed: Map<string, Set<string>>, minWeakRatio: number): Candidate[] {
  const out: Candidate[] = [];
  for (const em of model.entries) {
    const c = evaluateEntry(em, observed, minWeakRatio);
    if (c) out.push(c);
  }
  return out;
}

/**
 * 古籍匹配。规则：
 * - 同一特征下的条件满足任一即可；
 * - 已观察到的特征与条件相反：整条排除；没观察到的特征：不下断语，该条最多弱命中；
 * - 全部条件满足为强命中（full），部分满足且满足比例够高为弱命中（partial）；
 * - 被排除或全部条件都无法验证的条目永远不会命中；
 * - 强命中且映射表有 derive 的条目，会推出「花色雅号」之类的派生特征，再匹配一轮。
 */
export function matchLore(model: MatchModel, features: readonly ObservedFeature[], options: MatchOptions = {}): LoreHitDetail[] {
  const cfg = model.config;
  const max = options.max ?? cfg.max;
  const maxWeak = options.maxWeak ?? cfg.maxWeak;
  const minWeakRatio = options.minWeakRatio ?? cfg.minWeakRatio;
  const minConfidence = options.minConfidence ?? cfg.minConfidence;

  const { values: observed } = normalizeObserved(model.vocab, features, minConfidence);

  const first = evaluateAll(model, observed, minWeakRatio);
  const derivedObserved = new Map<string, Set<string>>();
  for (const [k, v] of observed) derivedObserved.set(k, new Set(v));
  let derivedAny = false;
  for (const c of first) {
    if (c.strength !== "full") continue;
    for (const d of c.em.derives) {
      const set = derivedObserved.get(d.feature) ?? new Set<string>();
      if (!set.has(d.value)) {
        set.add(d.value);
        derivedObserved.set(d.feature, set);
        derivedAny = true;
      }
    }
  }
  const candidates = derivedAny ? evaluateAll(model, derivedObserved, minWeakRatio) : first;

  const rank = new Map(cfg.layerRank.map((layer, i) => [layer, i] as const));
  const layerOf = (c: Candidate) => rank.get(c.em.entry.source_layer) ?? cfg.layerRank.length;
  candidates.sort((a, b) => {
    if (a.strength !== b.strength) return a.strength === "full" ? -1 : 1;
    const an = a.em.entry.entry_name ? 0 : 1;
    const bn = b.em.entry.entry_name ? 0 : 1;
    if (an !== bn) return an - bn;
    if (a.matched.length !== b.matched.length) return b.matched.length - a.matched.length;
    if (a.ratio !== b.ratio) return b.ratio - a.ratio;
    if (a.breadth !== b.breadth) return a.breadth - b.breadth;
    if (layerOf(a) !== layerOf(b)) return layerOf(a) - layerOf(b);
    return a.em.entry.id < b.em.entry.id ? -1 : a.em.entry.id > b.em.entry.id ? 1 : 0;
  });

  // 先挑能覆盖新特征的，再按排名补满：同一特征（比如毛色）有一堆条文时，不挤掉其他特征的条文。
  const picked = new Set<Candidate>();
  const covered = new Set<string>();
  let weak = 0;
  const related = (a: Candidate, b: Candidate) =>
    (a.em.entry.related_ids ?? []).includes(b.em.entry.id) || (b.em.entry.related_ids ?? []).includes(a.em.entry.id);
  const pass = (needNew: boolean) => {
    for (const c of candidates) {
      if (picked.size >= max) return;
      if (picked.has(c)) continue;
      if (needNew && !c.matched.some((m) => !covered.has(m.feature))) continue;
      if (c.strength === "partial" && weak >= maxWeak) continue;
      // 口诀版与按语版是同一说法、互相指向，只留排名靠前的一条。
      if ([...picked].some((p) => related(p, c))) continue;
      if (c.strength === "partial") weak += 1;
      picked.add(c);
      for (const m of c.matched) covered.add(m.feature);
    }
  };
  pass(true);
  pass(false);

  return candidates.filter((c) => picked.has(c)).map(toHit);
}

function toHit(c: Candidate): LoreHitDetail {
  const e = c.em.entry;
  return {
    entryId: e.id,
    strength: c.strength,
    matched: c.matched,
    quote: e.quote,
    citation: { book: e.book, layer: e.source_layer, marker: e.source_marker ?? null },
    polarity: e.polarity,
    entryName: e.entry_name ?? null,
    unmatched: c.unmatched,
  };
}
