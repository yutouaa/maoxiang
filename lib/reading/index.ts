export {
  CitationReplacer,
  PLACEHOLDER_CLOSE,
  PLACEHOLDER_OPEN,
  assembleSection,
  defaultRender,
} from "./citations";
export type {
  AssembledSection,
  CitationReplacerOptions,
  DroppedPlaceholder,
  ReadingBlock,
} from "./citations";
export { composeSection, planReading } from "./compose";
export type { ComposeDeps, ReadingPlan, SectionPrompt } from "./compose";
export { buildSectionMaterial, buildWhitelist, citationSources, splitTitles } from "./facts";
export type { FacesContext, SectionMaterial } from "./facts";
export { buildUniverse, createCritic, normalizeForGrams, partialBoundary, violationStrings } from "./critic";
export type {
  Critic,
  CriticData,
  CriticInput,
  CriticLoreEntry,
  CriticResult,
  CriticRule,
  CriticViolation,
} from "./critic";
export { parseCriticConfig } from "./critic-config";
export type { CriticConfig } from "./critic-config";
export {
  clearReadingCache,
  loadCritic,
  loadCriticConfig,
  loadPhrases,
  loadPrompts,
  loadRedline,
  speciesDir,
} from "./load";
export { MAX_PHRASE_CHARS, allPhraseTexts, parsePhrases } from "./phrases";
export type { Element, PhraseLibrary, RelationType, SeasonState, TenGod } from "./phrases";
export { parsePrompts, renderSystemPrompt, renderTemplate } from "./prompts";
export type { PromptSet } from "./prompts";
export { findRedlines, parseRedline } from "./redline";
export type { Redline, RedlineHit } from "./redline";
export {
  BRANCHES,
  ELEMENTS,
  NAYIN,
  RELATION_TYPES,
  SEASON_STATES,
  SIXTY_GANZHI,
  STEMS,
  TEN_GODS,
  findGanzhiPairs,
} from "./terms";
export { READING_SECTIONS, pillarsOf } from "./types";
export type {
  ChartFacts,
  ChatMessage,
  CitationSource,
  FlowFacts,
  PetContext,
  PetSex,
  PillarFacts,
  ReadingInputs,
  ReadingSectionKey,
  Tone,
  Whitelist,
} from "./types";
export { buildBareRules, buildRulesReading } from "./rules";
export type { RulesBlock, RulesReading, RulesSection } from "./rules";
export { DEFAULT_WRITER_OPTIONS, createReadingWriter } from "./writer";
export type { ReadingWriterDeps, WriterOptions } from "./writer";
