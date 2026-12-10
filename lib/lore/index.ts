export { buildLore, createIndex, featureValueKey } from "./build";
export type { BuildLoreOptions, LoreSourceFile } from "./build";
export { CHECKSUM_FILE, parseChecksums, verifyLoreChecksums } from "./checksums";
export type { ChecksumMismatch } from "./checksums";
export { filterReasons, readLoreConfig } from "./config";
export { LoreLoadError } from "./errors";
export {
  ENTRY_FILE_PATTERN,
  SCHEMA_FILE,
  VOCAB_FILE,
  assertSpeciesId,
  clearLoreCache,
  loadLore,
  loadLoreFromDir,
  resolveLoreDir,
} from "./load";
export { formatLoreReport } from "./report";
export type * from "./types";
export { matchLore } from "./match";
export type { MatchOptions } from "./match";
export { buildMatchModel } from "./model";
export type { ConditionGroup, EntryModel, MatchModel } from "./model";
export { clearMatcherCache, FEATURES_FILE, LORE_MAP_FILE, loadLoreMatcher } from "./matcher";
export type { LoreMatcher } from "./matcher";
export { parseFeatureSpec, parseLoreMap } from "./spec";
export { FeatureVocabulary, normalizeObserved } from "./vocab";
export type { NormalizedObservation } from "./vocab";
