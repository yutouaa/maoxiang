import Ajv from "ajv";
import { LoreLoadError } from "./errors";
import type { FeatureSpec, LoreMap } from "./types";

const stringArray = { type: "array", items: { type: "string", minLength: 1 } };

const featureSpecSchema = {
  type: "object",
  required: ["schemaVersion", "residual", "features"],
  properties: {
    schemaVersion: { const: 1 },
    $comment: { type: "string" },
    residual: { type: "string", minLength: 1 },
    features: {
      type: "array",
      items: {
        type: "object",
        required: ["id", "photo_observable", "cardinality", "atoms"],
        additionalProperties: false,
        properties: {
          id: { type: "string", minLength: 1 },
          photo_observable: { enum: ["是", "部分", "否"] },
          cardinality: { enum: ["one", "many"] },
          atoms: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              required: ["id", "aliases", "extract"],
              additionalProperties: false,
              properties: {
                id: { type: "string", minLength: 1 },
                aliases: stringArray,
                extract: { type: "boolean" },
                gloss: { type: "string" },
                brief: { type: "string" },
                // 只给界面用：古称的白话叫法与色样，不进提示词
                plain: { type: "string", minLength: 1 },
                swatch: { type: "array", minItems: 1, items: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" } },
              },
            },
          },
        },
      },
    },
  },
  additionalProperties: false,
};

const valueMapping = {
  oneOf: [
    stringArray,
    {
      type: "object",
      required: ["atoms", "partial"],
      additionalProperties: false,
      properties: { atoms: stringArray, partial: { const: true } },
    },
    { type: "null" },
  ],
};

const featureValue = {
  type: "object",
  required: ["feature", "value"],
  additionalProperties: false,
  properties: { feature: { type: "string" }, value: { type: "string" } },
};

const loreMapSchema = {
  type: "object",
  required: ["schemaVersion", "unverifiable_features", "matching", "values", "exclude", "overrides", "derive"],
  additionalProperties: false,
  properties: {
    schemaVersion: { const: 1 },
    $comment: { type: "string" },
    unverifiable_features: stringArray,
    matching: {
      type: "object",
      required: ["max", "maxWeak", "minWeakRatio", "minConfidence", "layerRank"],
      additionalProperties: false,
      properties: {
        max: { type: "integer", minimum: 1 },
        maxWeak: { type: "integer", minimum: 0 },
        minWeakRatio: { type: "number", exclusiveMinimum: 0, maximum: 1 },
        minConfidence: { type: "number", minimum: 0, maximum: 1 },
        layerRank: stringArray,
      },
    },
    values: { type: "object", additionalProperties: { type: "object", additionalProperties: valueMapping } },
    exclude: { type: "object", additionalProperties: { type: "string", minLength: 1 } },
    overrides: {
      type: "object",
      additionalProperties: {
        type: "object",
        required: ["note"],
        additionalProperties: false,
        properties: {
          note: { type: "string", minLength: 1 },
          drop: { type: "array", items: featureValue },
          replace: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              required: ["feature", "atoms"],
              additionalProperties: false,
              properties: { feature: { type: "string" }, atoms: stringArray, partial: { type: "boolean" } },
            },
          },
        },
      },
    },
    derive: { type: "object", additionalProperties: { type: "array", items: featureValue } },
  },
};

const ajv = new Ajv({ strict: true, allErrors: true });
const validateFeatureSpec = ajv.compile(featureSpecSchema);
const validateLoreMap = ajv.compile(loreMapSchema);

function describe(errors: typeof validateFeatureSpec.errors): string[] {
  return (errors ?? []).slice(0, 5).map((e) => `${e.instancePath || "/"} ${e.message ?? ""}`.trim());
}

/** 校验并返回特征词表。特征与取值不能重名，别名不能与同特征的其他取值冲突。 */
export function parseFeatureSpec(data: unknown, label = "features.json"): FeatureSpec {
  if (!validateFeatureSpec(data)) {
    throw new LoreLoadError(describe(validateFeatureSpec.errors).map((m) => `${label}：${m}`));
  }
  const spec = data as unknown as FeatureSpec;
  const problems: string[] = [];
  const featureIds = new Set<string>();
  for (const f of spec.features) {
    if (featureIds.has(f.id)) problems.push(`${label}：特征「${f.id}」重复`);
    featureIds.add(f.id);
    const names = new Map<string, string>();
    for (const a of f.atoms) {
      for (const name of [a.id, ...a.aliases]) {
        const prev = names.get(name);
        if (prev !== undefined && prev !== a.id) {
          problems.push(`${label}：特征「${f.id}」里「${name}」同时是「${prev}」与「${a.id}」的写法`);
        }
        names.set(name, a.id);
      }
      if (a.id === spec.residual) problems.push(`${label}：特征「${f.id}」的取值不能叫「${spec.residual}」`);
    }
    const ids = f.atoms.map((a) => a.id);
    if (new Set(ids).size !== ids.length) problems.push(`${label}：特征「${f.id}」的取值编号重复`);
  }
  if (problems.length > 0) throw new LoreLoadError(problems);
  return spec;
}

export function parseLoreMap(data: unknown, label = "lore-map.json"): LoreMap {
  if (!validateLoreMap(data)) {
    throw new LoreLoadError(describe(validateLoreMap.errors).map((m) => `${label}：${m}`));
  }
  return data as unknown as LoreMap;
}
