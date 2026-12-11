import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { LoreLoadError } from "./errors";
import { loadLore, resolveSpeciesDir } from "./load";
import { matchLore, type MatchOptions } from "./match";
import { buildMatchModel, type MatchModel } from "./model";
import { parseFeatureSpec, parseLoreMap } from "./spec";
import { FeatureVocabulary } from "./vocab";
import type { LoreConfig, LoreHitDetail, ObservedFeature } from "./types";

export const FEATURES_FILE = "features.json";
export const LORE_MAP_FILE = path.join("rules", "lore-map.json");

/** 加载好的某物种的匹配器（内部用）。契约里的同名接口见 contract.ts 的 createLoreMatcher。 */
export interface LoadedLoreMatcher {
  species: string;
  model: MatchModel;
  vocab: FeatureVocabulary;
  match(features: readonly ObservedFeature[], options?: MatchOptions): LoreHitDetail[];
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new LoreLoadError([`${path.basename(file)} 读取或解析失败：${(err as Error).message}`]);
  }
}

const cache = new Map<string, LoadedLoreMatcher>();

/**
 * 加载某物种的匹配器：古籍可展示集 + 特征词表 + 映射表。
 * 物种没有 features.json 时（例如还没有古籍的物种）返回空匹配器，永远没有命中。
 */
export function loadLoreMatcher(
  species: string,
  options: { root?: string; config?: LoreConfig } = {},
): LoadedLoreMatcher {
  const key = `${options.root ?? process.cwd()}|${species}|${options.config?.showUndecided ?? "env"}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const { index } = loadLore(species, { root: options.root, config: options.config });
  const speciesDir = resolveSpeciesDir(species, options.root);
  const featuresPath = path.join(speciesDir, FEATURES_FILE);
  const mapPath = path.join(speciesDir, LORE_MAP_FILE);

  if (!existsSync(featuresPath) || !existsSync(mapPath)) {
    if (index.entries.length > 0) {
      throw new LoreLoadError([`${species} 有古籍条目，但缺少 ${FEATURES_FILE} 或 ${LORE_MAP_FILE}`]);
    }
  }

  const vocab = new FeatureVocabulary(
    existsSync(featuresPath)
      ? parseFeatureSpec(readJson(featuresPath), `${species}/${FEATURES_FILE}`)
      : { schemaVersion: 1, residual: "其他", features: [] },
  );
  const loreMap = existsSync(mapPath)
    ? parseLoreMap(readJson(mapPath), `${species}/rules/lore-map.json`)
    : {
        schemaVersion: 1 as const,
        unverifiable_features: [],
        matching: { max: 6, maxWeak: 2, minWeakRatio: 0.5, minConfidence: 0.5, layerRank: [] },
        values: {},
        exclude: {},
        overrides: {},
        derive: {},
      };

  const model = buildMatchModel(index, vocab, loreMap);
  const matcher: LoadedLoreMatcher = {
    species,
    model,
    vocab,
    match: (features, opts) => matchLore(model, features, opts),
  };
  cache.set(key, matcher);
  return matcher;
}

export function clearMatcherCache(): void {
  cache.clear();
}
