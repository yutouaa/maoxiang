import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { assertSpeciesId } from "../lore";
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

export function clearReadingCache(): void {
  phraseCache.clear();
  redlineCache.clear();
  promptCache.clear();
}
