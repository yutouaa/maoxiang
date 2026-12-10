import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { assertSpeciesId, loadLore, loadLoreMatcher } from "../lore";
import { createCritic, type Critic } from "./critic";
import { parseCriticConfig, type CriticConfig } from "./critic-config";
import { parsePhrases, type PhraseLibrary } from "./phrases";
import { parsePrompts, type PromptSet } from "./prompts";
import { parseRedline, type Redline } from "./redline";

/** species/<id> 的绝对路径。 */
export function speciesDir(species: string, root: string = process.cwd()): string {
  assertSpeciesId(species);
  return path.join(root, "species", species);
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new Error(`${path.basename(file)} 读取或解析失败：${(err as Error).message}`);
  }
}

const phraseCache = new Map<string, PhraseLibrary>();
const redlineCache = new Map<string, Redline>();
const promptCache = new Map<string, PromptSet>();
const criticConfigCache = new Map<string, CriticConfig>();
const criticCache = new Map<string, Critic>();

export function loadPhrases(species: string, root?: string): PhraseLibrary {
  const file = path.join(speciesDir(species, root), "rules", "phrases.json");
  const hit = phraseCache.get(file);
  if (hit) return hit;
  if (!existsSync(file)) throw new Error(`${species} 缺少推演短语库 rules/phrases.json`);
  const lib = parsePhrases(readJson(file), `${species}/rules/phrases.json`);
  phraseCache.set(file, lib);
  return lib;
}

export function loadRedline(species: string, root?: string): Redline {
  const file = path.join(speciesDir(species, root), "prompts", "redline.json");
  const hit = redlineCache.get(file);
  if (hit) return hit;
  if (!existsSync(file)) throw new Error(`${species} 缺少红线词表 prompts/redline.json`);
  const rl = parseRedline(readJson(file));
  redlineCache.set(file, rl);
  return rl;
}

export function loadPrompts(species: string, root?: string): PromptSet {
  const file = path.join(speciesDir(species, root), "prompts", "prompts.json");
  const hit = promptCache.get(file);
  if (hit) return hit;
  if (!existsSync(file)) throw new Error(`${species} 缺少解读提示词 prompts/prompts.json`);
  const p = parsePrompts(readJson(file), `${species}/prompts/prompts.json`);
  promptCache.set(file, p);
  return p;
}

export function loadCriticConfig(species: string, root?: string): CriticConfig {
  const file = path.join(speciesDir(species, root), "prompts", "critic.json");
  const hit = criticConfigCache.get(file);
  if (hit) return hit;
  if (!existsSync(file)) throw new Error(`${species} 缺少后置校验参数 prompts/critic.json`);
  const cfg = parseCriticConfig(readJson(file), `${species}/prompts/critic.json`);
  criticConfigCache.set(file, cfg);
  return cfg;
}

/** 某物种的校验器：红线词、特征词表、全部古籍条目（含被过滤的）、短语库一并装好。 */
export function loadCritic(species: string, root?: string): Critic {
  const key = `${root ?? process.cwd()}|${species}`;
  const hit = criticCache.get(key);
  if (hit) return hit;
  const matcher = loadLoreMatcher(species, { root });
  const critic = createCritic({
    config: loadCriticConfig(species, root),
    redline: loadRedline(species, root),
    vocab: matcher.vocab,
    phrases: loadPhrases(species, root),
    sexTerms: loadPrompts(species, root).terms.sex,
    lore: loadLore(species, { root }).all,
  });
  criticCache.set(key, critic);
  return critic;
}

export function clearReadingCache(): void {
  criticConfigCache.clear();
  criticCache.clear();
  phraseCache.clear();
  redlineCache.clear();
  promptCache.clear();
}
