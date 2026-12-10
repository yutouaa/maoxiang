import { readdirSync } from "node:fs";
import {
  SCHEMA_VERSION,
  loreEntrySchema,
  type FeaturesJSON,
  type LoreEntry,
  type LoreHit,
  type LoreMatcher,
  type LoreResult,
} from "@/lib/contracts";
import { getSpeciesPack } from "@/lib/species";

/**
 * 简化的古籍匹配（mock 模式、示例与狗桩管线测试用）：读 species/<id>/lore/03-条目-*.json，
 * 只取可展示的条文（非贬义、非隐藏），按条件逐项比对特征取值。正式实现是 lib/lore（T5）。
 * 不写物种字面量：一切路径经 getSpeciesPack。
 */
const MAX_HITS = 8;

interface Vocabulary {
  [feature: string]: { values: string[] };
}

interface Loaded {
  entries: LoreEntry[];
  vocabulary: Vocabulary;
}

export function createMockLoreMatcher(): LoreMatcher {
  const cache = new Map<string, Loaded>();

  function load(species: string): Loaded {
    const hit = cache.get(species);
    if (hit) return hit;
    const pack = getSpeciesPack(species);
    const entries: LoreEntry[] = [];
    if (pack.parts.lore) {
      const dir = pack.resolve("lore");
      for (const f of readdirSync(dir).filter((n) => /^03-条目-.*\.json$/.test(n)).sort()) {
        const list = pack.readJson<unknown[]>(`lore/${f}`);
        for (const raw of list) {
          const parsed = loreEntrySchema.safeParse({ ...(raw as object), species });
          if (parsed.success && parsed.data.polarity !== "贬" && !parsed.data.site_hidden) entries.push(parsed.data);
        }
      }
    }
    let vocabulary: Vocabulary = {};
    try {
      vocabulary = pack.readJson<Vocabulary>("lore/04-特征词表.json");
    } catch {
      /* 没有词表：任何取值都视为未知 */
    }
    const loaded = { entries, vocabulary };
    cache.set(species, loaded);
    return loaded;
  }

  return {
    match(species, features: FeaturesJSON | null): LoreResult {
      const { entries } = load(species);
      const have = new Set((features?.features ?? []).map((f) => `${f.feature}\u0000${f.value}`));
      const hits: LoreHit[] = [];
      for (const e of entries) {
        if (e.conditions.length === 0) continue;
        const matched = e.conditions.filter((c) => have.has(`${c.feature}\u0000${c.value}`));
        if (matched.length === 0) continue;
        hits.push({
          entryId: e.id,
          strength: matched.length === e.conditions.length ? "full" : "partial",
          matched: matched.map((c) => ({ feature: c.feature, value: c.value })),
          quote: e.quote,
          citation: { book: e.book, layer: e.source_layer, marker: e.source_marker ?? null },
          polarity: e.polarity,
        });
      }
      hits.sort((a, b) => (a.strength === b.strength ? 0 : a.strength === "full" ? -1 : 1));
      return { schemaVersion: SCHEMA_VERSION, species, hits: hits.slice(0, MAX_HITS) };
    },
    isKnownFeatureValue(species, feature, value) {
      return load(species).vocabulary[feature]?.values.includes(value) ?? false;
    },
  };
}
