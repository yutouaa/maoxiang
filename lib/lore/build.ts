import Ajv from "ajv";
import { filterReasons } from "./config";
import { LoreLoadError } from "./errors";
import type {
  FilterReason,
  LoreConfig,
  LoreEntry,
  LoreIndex,
  LoreLoadResult,
  LoreReport,
  LoreVocab,
  RawLoreEntry,
} from "./types";

export interface LoreSourceFile {
  name: string;
  entries: unknown[];
}

export interface BuildLoreOptions {
  species: string;
  files: LoreSourceFile[];
  /** 条目的 JSON Schema（species/<id>/lore/schema.json）。 */
  schema: object;
  /** 特征词表，给了就检查每个条件的特征与取值都在词表里。 */
  vocab?: LoreVocab;
  config: LoreConfig;
}

export function featureValueKey(feature: string, value: string): string {
  return `${feature}\u0000${value}`;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function bump(table: Record<string, { total: number; displayable: number }>, key: string, shown: boolean) {
  const row = (table[key] ??= { total: 0, displayable: 0 });
  row.total += 1;
  if (shown) row.displayable += 1;
}

/**
 * 校验、过滤、建索引、出统计。纯函数，不碰文件系统。
 * 数据有任何问题都整体失败（LoreLoadError），不会悄悄丢条目。
 */
export function buildLore(options: BuildLoreOptions): LoreLoadResult {
  const { species, files, schema, vocab, config } = options;
  const problems: string[] = [];

  // 书中的 juan 不在 schema 的 properties 里但在 required 里，所以关掉 strictRequired，其余保持严格。
  const ajv = new Ajv({ strict: true, strictRequired: false, allErrors: true });
  const validate = ajv.compile(schema);

  const loaded: { file: string; entry: LoreEntry }[] = [];
  const seen = new Map<string, string>();

  for (const file of files) {
    file.entries.forEach((raw, i) => {
      const where = `${file.name}[${i}]`;
      if (!validate(raw)) {
        const detail = (validate.errors ?? [])
          .slice(0, 3)
          .map((e) => `${e.instancePath || "/"} ${e.message ?? ""}`.trim())
          .join("；");
        problems.push(`${where} 不符合 schema：${detail}`);
        return;
      }
      const entry = raw as unknown as RawLoreEntry;
      if (entry.quote.trim().length === 0) problems.push(`${where} ${entry.id}：quote 为空`);
      if (entry.char_end - entry.char_start !== [...entry.quote].length) {
        problems.push(`${where} ${entry.id}：char_end - char_start 与 quote 字数不符`);
      }
      const prev = seen.get(entry.id);
      if (prev) problems.push(`${where} ${entry.id}：编号与 ${prev} 重复`);
      else seen.set(entry.id, where);
      if (vocab) {
        for (const c of entry.conditions) {
          const f = vocab[c.feature];
          if (!f) problems.push(`${where} ${entry.id}：特征「${c.feature}」不在词表里`);
          else if (!f.values.includes(c.value)) {
            problems.push(`${where} ${entry.id}：特征「${c.feature}」的取值「${c.value}」不在词表里`);
          }
        }
      }
      loaded.push({ file: file.name, entry: { ...entry, species } });
    });
  }

  for (const { file, entry } of loaded) {
    for (const rel of entry.related_ids ?? []) {
      if (!seen.has(rel)) problems.push(`${file} ${entry.id}：related_ids 指向不存在的 ${rel}`);
    }
  }

  if (problems.length > 0) throw new LoreLoadError(problems);

  const report: LoreReport = {
    species,
    config,
    files: files.map((f) => ({ name: f.name, entries: f.entries.length })),
    total: loaded.length,
    displayable: 0,
    filtered: {
      total: 0,
      byReason: { site_hidden: 0, polarity_negative: 0, polarity_undecided: 0 },
      multiReason: 0,
    },
    byBook: {},
    bySourceLayer: {},
    byPolarity: {},
  };

  const shown: LoreEntry[] = [];
  for (const { entry } of loaded) {
    const reasons: FilterReason[] = filterReasons(entry, config);
    const visible = reasons.length === 0;
    bump(report.byBook, entry.book, visible);
    bump(report.bySourceLayer, entry.source_layer, visible);
    bump(report.byPolarity, entry.polarity, visible);
    deepFreeze(entry);
    if (visible) {
      shown.push(entry);
    } else {
      report.filtered.total += 1;
      for (const r of reasons) report.filtered.byReason[r] += 1;
      if (reasons.length > 1) report.filtered.multiReason += 1;
    }
  }
  report.displayable = shown.length;

  return { index: createIndex(species, shown), report, all: Object.freeze(loaded.map((l) => l.entry)) };
}

/** 只用可展示的条目建索引：被过滤的条目不进任何索引。 */
export function createIndex(species: string, shown: readonly LoreEntry[]): LoreIndex {
  const byId = new Map<string, LoreEntry>();
  const byFeatureValue = new Map<string, LoreEntry[]>();
  const byFeature = new Map<string, LoreEntry[]>();
  const books: string[] = [];

  for (const entry of shown) {
    byId.set(entry.id, entry);
    if (!books.includes(entry.book)) books.push(entry.book);
    const featureSeen = new Set<string>();
    const pairSeen = new Set<string>();
    for (const c of entry.conditions) {
      const key = featureValueKey(c.feature, c.value);
      if (!pairSeen.has(key)) {
        pairSeen.add(key);
        const list = byFeatureValue.get(key) ?? [];
        list.push(entry);
        byFeatureValue.set(key, list);
      }
      if (!featureSeen.has(c.feature)) {
        featureSeen.add(c.feature);
        const list = byFeature.get(c.feature) ?? [];
        list.push(entry);
        byFeature.set(c.feature, list);
      }
    }
  }

  return {
    species,
    entries: Object.freeze([...shown]),
    byId,
    byFeatureValue,
    byFeature,
    books: Object.freeze(books),
  };
}
