import { LoreLoadError } from "./errors";
import type { FeatureVocabulary } from "./vocab";
import type { LoreEntry, LoreIndex, LoreMap, MatchingConfig, ValueMapping } from "./types";

/** 一条古籍条目里，同一特征的条件合并后的样子。 */
export interface ConditionGroup {
  feature: string;
  /** 满足这组条件的原子取值，同一特征下多个条件取并集。 */
  atoms: ReadonlySet<string>;
  /** 古籍写法比原子更严，满足也只算部分满足。 */
  partial: boolean;
  /** false：照片确认不了，这组条件永远不会被满足。 */
  verifiable: boolean;
  /** 古籍原写法（特征与取值），给提示词说明「没确认的部分」用。 */
  raw: { feature: string; value: string }[];
}

export interface EntryModel {
  entry: LoreEntry;
  groups: readonly ConditionGroup[];
  derives: readonly { feature: string; value: string }[];
}

export interface MatchModel {
  species: string;
  index: LoreIndex;
  vocab: FeatureVocabulary;
  config: MatchingConfig;
  entries: readonly EntryModel[];
  /** 可展示、但没有进匹配的条目编号（排除、或条件全部无法验证）。 */
  unmatchable: readonly string[];
}

interface Item {
  feature: string;
  atoms: string[] | null;
  partial: boolean;
  raw: { feature: string; value: string };
}

function sameCondition(a: { feature: string; value: string }, b: { feature: string; value: string }): boolean {
  return a.feature === b.feature && a.value === b.value;
}

/**
 * 把可展示的古籍条目与词表、映射表合在一起，预先算好每条的条件分组。
 * 映射表缺项、引用了词表里没有的原子，都在这里整体报错，不留到匹配时才发现。
 */
export function buildMatchModel(index: LoreIndex, vocab: FeatureVocabulary, map: LoreMap): MatchModel {
  const problems: string[] = [];
  const unverifiable = new Set(map.unverifiable_features);

  const checkAtoms = (where: string, feature: string, atoms: string[]) => {
    if (!vocab.feature(feature)) {
      problems.push(`${where}：特征「${feature}」不在特征词表里`);
      return;
    }
    for (const a of atoms) {
      if (!vocab.hasAtom(feature, a)) problems.push(`${where}：「${feature}」里没有取值「${a}」`);
    }
  };

  const resolve = (feature: string, value: string, where: string): ValueMapping | undefined => {
    if (unverifiable.has(feature)) return null;
    const mapped = map.values[feature]?.[value];
    if (mapped === undefined) {
      problems.push(`${where}：古籍条件「${feature}=${value}」没有映射`);
      return undefined;
    }
    if (mapped !== null) checkAtoms(`${where} 映射「${feature}=${value}」`, feature, Array.isArray(mapped) ? mapped : mapped.atoms);
    return mapped;
  };

  const entries: EntryModel[] = [];
  const unmatchable: string[] = [];

  for (const entry of index.entries) {
    if (map.exclude[entry.id] !== undefined) {
      unmatchable.push(entry.id);
      continue;
    }
    const override = map.overrides[entry.id];
    const items: Item[] = [];

    if (override?.replace) {
      for (const r of override.replace) {
        checkAtoms(`${entry.id} 的 replace`, r.feature, r.atoms);
        items.push({
          feature: r.feature,
          atoms: r.atoms,
          partial: r.partial === true,
          raw: { feature: r.feature, value: r.atoms.join("、") },
        });
      }
    } else {
      const dropped = override?.drop ?? [];
      for (const d of dropped) {
        if (!entry.conditions.some((c) => sameCondition(c, d))) {
          problems.push(`${entry.id}：overrides.drop 的「${d.feature}=${d.value}」不是这条的条件`);
        }
      }
      for (const c of entry.conditions) {
        if (dropped.some((d) => sameCondition(c, d))) continue;
        const mapped = resolve(c.feature, c.value, entry.id);
        if (mapped === undefined) continue;
        const raw = { feature: c.feature, value: c.value };
        if (mapped === null) items.push({ feature: c.feature, atoms: null, partial: true, raw });
        else if (Array.isArray(mapped)) items.push({ feature: c.feature, atoms: mapped, partial: false, raw });
        else items.push({ feature: c.feature, atoms: mapped.atoms, partial: true, raw });
      }
    }

    for (const d of map.derive[entry.id] ?? []) checkAtoms(`${entry.id} 的 derive`, d.feature, [d.value]);

    // 同一特征的条件合并：取值取并集（满足任一即可）。
    const groups: ConditionGroup[] = [];
    for (const item of items) {
      let g = groups.find((x) => x.feature === item.feature);
      if (!g) {
        g = { feature: item.feature, atoms: new Set<string>(), partial: false, verifiable: false, raw: [] };
        groups.push(g);
      }
      g.raw.push(item.raw);
      if (item.atoms !== null) {
        for (const a of item.atoms) (g.atoms as Set<string>).add(a);
        g.verifiable = true;
      }
      if (item.partial) g.partial = true;
    }

    if (!groups.some((g) => g.verifiable)) {
      unmatchable.push(entry.id);
      continue;
    }
    entries.push({ entry, groups, derives: map.derive[entry.id] ?? [] });
  }

  for (const id of Object.keys(map.derive)) {
    if (!index.byId.has(id)) continue;
    if (map.exclude[id] !== undefined) problems.push(`${id}：已排除的条目不能有 derive`);
  }

  if (problems.length > 0) throw new LoreLoadError(problems);
  return { species: index.species, index, vocab, config: map.matching, entries, unmatchable };
}
