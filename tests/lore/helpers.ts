import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { RawLoreEntry } from "../../lib/lore/types";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const SPECIES = "cat";
export const LORE_DIR = path.join(ROOT, "species", SPECIES, "lore");

export function readRawEntries(file: string): RawLoreEntry[] {
  return JSON.parse(readFileSync(path.join(LORE_DIR, file), "utf8")) as RawLoreEntry[];
}

export function readAllRawEntries(): RawLoreEntry[] {
  return [...readRawEntries("03-条目-猫乘.json"), ...readRawEntries("03-条目-猫苑.json")];
}

export function readSchema(): object {
  return JSON.parse(readFileSync(path.join(LORE_DIR, "schema.json"), "utf8")) as object;
}

/** 最小合法条目，测试里按需覆盖字段。 */
export function makeEntry(overrides: Partial<RawLoreEntry> = {}): RawLoreEntry {
  const quote = overrides.quote ?? "测试引文甲";
  return {
    id: "test-001",
    book: "猫苑",
    juan: "卷一",
    men: "形相",
    scope: "本门",
    para_id: 1,
    char_start: 0,
    char_end: [...quote].length,
    entry_name: null,
    quote,
    judgment_quote: null,
    source_layer: "引书",
    source_marker: null,
    attributed_to: null,
    cited_book: null,
    conditions: [],
    polarity: "中性",
    related_ids: [],
    kanxiang_paraphrase: null,
    flags: [],
    site_hidden: false,
    ...overrides,
  };
}
