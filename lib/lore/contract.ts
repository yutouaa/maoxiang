// 把古籍匹配器接到契约（lib/contracts）的 LoreMatcher 接口上。
// 内部的 LoreHitDetail 比契约的 LoreHit 多两个字段（雅号、尚未确认的条件），给解读提示词用；
// 对外只给契约规定的字段。

import type { FeaturesJSON, LoreHit as ContractLoreHit, LoreMatcher as ContractLoreMatcher, LoreResult } from "../contracts";
import { loadLoreMatcher } from "./matcher";
import type { LoreConfig, LoreHit, LoreHitDetail, ObservedFeature } from "./types";

export interface LoreMatcherDeps {
  /** 数据根目录（含 species/），默认当前工作目录。 */
  root?: string;
  config?: LoreConfig;
}

/** 去掉内部字段，只留契约里的字段。 */
export function toContractHit(hit: LoreHit): ContractLoreHit {
  return {
    entryId: hit.entryId,
    strength: hit.strength,
    matched: hit.matched.map((m) => ({ feature: m.feature, value: m.value })),
    quote: hit.quote,
    citation: { book: hit.citation.book, layer: hit.citation.layer, marker: hit.citation.marker },
    polarity: hit.polarity,
  };
}

function observed(features: FeaturesJSON | null): ObservedFeature[] {
  return (features?.features ?? []).map((f) => ({
    feature: f.feature,
    value: f.value,
    confidence: f.confidence,
    source: f.source,
  }));
}

/** 契约的 LoreMatcher，实现是同步的（契约允许同步或异步），测试里可以直接取值。 */
export interface SyncLoreMatcher extends ContractLoreMatcher {
  match(species: string, features: FeaturesJSON | null): LoreResult;
  isKnownFeatureValue(species: string, feature: string, value: string): boolean;
}

/** 没有特征（null）时没有命中；词表之外的特征与取值不产生命中。 */
export function createLoreMatcher(deps: LoreMatcherDeps = {}): SyncLoreMatcher {
  const load = (species: string) => loadLoreMatcher(species, { root: deps.root, config: deps.config });
  return {
    match(species, features): LoreResult {
      const hits = load(species).match(observed(features)).map(toContractHit);
      return { schemaVersion: 1, species, hits };
    },
    isKnownFeatureValue(species, feature, value): boolean {
      return load(species).vocab.normalize(feature, value) !== null;
    },
  };
}

/**
 * 把契约里的命中还原成解读用的详情（补上雅号与尚未确认的条件）。
 * 命中以 hits 为准（顺序、强弱、已相合项都不改）；找不到详情的条文，雅号为空、没有未确认项。
 */
export function describeHits(
  species: string,
  hits: readonly ContractLoreHit[],
  features: FeaturesJSON | null,
  deps: LoreMatcherDeps = {},
): LoreHitDetail[] {
  if (hits.length === 0) return [];
  const detail = new Map(
    loadLoreMatcher(species, { root: deps.root, config: deps.config })
      .match(observed(features))
      .map((d) => [d.entryId, d] as const),
  );
  return hits.map((h) => {
    const d = detail.get(h.entryId);
    return {
      ...h,
      matched: h.matched.map((m) => ({ ...m })),
      citation: { ...h.citation },
      entryName: d?.entryName ?? null,
      unmatched: d?.unmatched ?? [],
    };
  });
}
