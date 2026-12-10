import type { AtomSpec, FeatureDef, FeatureSpec, ObservedFeature } from "./types";

/** 特征词表：按特征取原子、别名归一。 */
export class FeatureVocabulary {
  readonly spec: FeatureSpec;
  private readonly byId = new Map<string, FeatureDef>();
  private readonly lookup = new Map<string, Map<string, string>>();

  constructor(spec: FeatureSpec) {
    this.spec = spec;
    for (const f of spec.features) {
      this.byId.set(f.id, f);
      const names = new Map<string, string>();
      for (const a of f.atoms) {
        names.set(a.id, a.id);
        for (const alias of a.aliases) names.set(alias, a.id);
      }
      this.lookup.set(f.id, names);
    }
  }

  get residual(): string {
    return this.spec.residual;
  }

  feature(id: string): FeatureDef | undefined {
    return this.byId.get(id);
  }

  atom(feature: string, atomId: string): AtomSpec | undefined {
    return this.byId.get(feature)?.atoms.find((a) => a.id === atomId);
  }

  hasAtom(feature: string, atomId: string): boolean {
    return this.atom(feature, atomId) !== undefined;
  }

  /**
   * 别名归一：返回原子取值，或「其他」；特征不在词表、取值认不出来时返回 null。
   * 认不出来的值一律忽略，不当作「其他」，免得乱写的值把条文排除掉。
   */
  normalize(feature: string, value: string): string | null {
    const names = this.lookup.get(feature);
    if (!names) return null;
    const v = value.trim();
    if (v === this.spec.residual) return this.spec.residual;
    return names.get(v) ?? null;
  }

  /** 视觉模型可以自动填的特征与取值（给 T4 生成枚举与提示词）。 */
  extractable(): { feature: FeatureDef; atoms: AtomSpec[] }[] {
    return this.spec.features
      .map((feature) => ({ feature, atoms: feature.atoms.filter((a) => a.extract) }))
      .filter((x) => x.atoms.length > 0);
  }
}

export interface NormalizedObservation {
  /** 特征 → 观察到的原子取值（可含「其他」）。 */
  values: Map<string, Set<string>>;
  /** 被忽略的输入：特征不在词表、取值认不出、置信度太低。 */
  ignored: { feature: string; value: string; reason: "unknown_feature" | "unknown_value" | "low_confidence" }[];
}

export function normalizeObserved(
  vocab: FeatureVocabulary,
  observed: readonly ObservedFeature[],
  minConfidence: number,
): NormalizedObservation {
  const values = new Map<string, Set<string>>();
  const ignored: NormalizedObservation["ignored"] = [];
  for (const o of observed) {
    if (!vocab.feature(o.feature)) {
      ignored.push({ feature: o.feature, value: o.value, reason: "unknown_feature" });
      continue;
    }
    if (o.source !== "user" && o.confidence !== undefined && o.confidence < minConfidence) {
      ignored.push({ feature: o.feature, value: o.value, reason: "low_confidence" });
      continue;
    }
    const atom = vocab.normalize(o.feature, o.value);
    if (atom === null) {
      ignored.push({ feature: o.feature, value: o.value, reason: "unknown_value" });
      continue;
    }
    const set = values.get(o.feature) ?? new Set<string>();
    set.add(atom);
    values.set(o.feature, set);
  }
  return { values, ignored };
}
