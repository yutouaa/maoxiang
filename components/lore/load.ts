import { loadLoreFromDir, readLoreConfig, type LoreEntry, type LoreIndex } from "@/lib/lore";
import { tryGetSpeciesPack } from "@/lib/species";

/**
 * 条目页用的古籍展示集：只含可展示的条目（lib/lore 已过滤 site_hidden、贬义、暂不展示的）。
 * 物种没有古籍目录时返回 null，页面据此 404。只能在服务端用。
 */
const cache = new Map<string, LoreIndex | null>();

export function loadDisplayLore(species: string): LoreIndex | null {
  if (cache.has(species)) return cache.get(species) ?? null;
  const pack = tryGetSpeciesPack(species);
  let index: LoreIndex | null = null;
  if (pack?.parts.lore) {
    const { index: loaded } = loadLoreFromDir({ species, dir: pack.resolve("lore"), config: readLoreConfig() });
    index = loaded.entries.length > 0 ? loaded : null;
  }
  cache.set(species, index);
  return index;
}

export interface LoreGroup {
  book: string;
  men: Array<{ men: string; entries: LoreEntry[] }>;
  count: number;
}

/** 按书、再按门类分组，保持数据里的原有顺序 */
export function groupLore(index: LoreIndex): LoreGroup[] {
  const groups = new Map<string, LoreGroup>();
  for (const book of index.books) groups.set(book, { book, men: [], count: 0 });
  for (const e of index.entries) {
    const g = groups.get(e.book) ?? { book: e.book, men: [], count: 0 };
    groups.set(e.book, g);
    let m = g.men.find((x) => x.men === e.men);
    if (!m) g.men.push((m = { men: e.men, entries: [] }));
    m.entries.push(e);
    g.count += 1;
  }
  return [...groups.values()].filter((g) => g.count > 0);
}

/** 总表里「书」与「门类」两级分组的锚点（总表的目录、条目页的面包屑共用，两边对得上） */
export const bookAnchor = (book: string) => `book-${book}`;
export const menAnchor = (book: string, men: string) => `men-${book}-${men}`;

/** 条目标题：有名号用名号，没有就取原文开头几个字（只作标题，不改动原文） */
export function entryTitle(e: LoreEntry): string {
  if (e.entry_name) return e.entry_name;
  const chars = [...e.quote];
  return chars.length > 16 ? `${chars.slice(0, 16).join("")}…` : e.quote;
}
