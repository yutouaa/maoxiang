import {
  isModelError,
  type FeatureItem,
  type ModelAdapter,
  type ModelRequest,
  type ModelUsage,
} from "@/lib/contracts";
import { parseFeatureSpec } from "@/lib/lore/spec";
import type { PhotoObservable } from "@/lib/lore/types";
import { FeatureVocabulary } from "@/lib/lore/vocab";
import type { SpeciesPack } from "@/lib/species";
import type { JsonMode } from "./inspect";
import { abortError, safeJson } from "./json";
import type { VisionFile } from "./pack";

/**
 * 特征抽取：一次看图调用，按物种特征词表（species/<id>/features.json）里 extract=true 的取值生成枚举与提示词。
 * 模型只回答「每个特征取哪个值、有几成把握」；越界的值由代码丢弃，置信度、status 都由代码按规则算。
 * 物种无关：特征名、取值、白话描述全部来自物种包，换物种只改数据。
 */

export type ExtractConfig = NonNullable<VisionFile["extract"]>;

/** 单次上限：质检加抽取合计的验收线是 p95 10 秒，抽取给 10 秒，失败重试一次的总预算由编排层的超时兜底。 */
export const EXTRACT_TIMEOUT_MS = 10_000;
/** 十几个特征、每个几个短字段；关推理后六七百 token 足够，留出余量。 */
export const EXTRACT_MAX_OUTPUT_TOKENS = 1500;

export const UNSEEN = "看不清";
/** 回答里列出「拿不准」的特征名的字段。比给每个特征各配一个把握字段省约四成输出 token，延迟明显更低。 */
export const UNSURE_KEY = "拿不准";
export const CONFIDENCE_SURE = 0.9;
export const CONFIDENCE_UNSURE = 0.4;
/** 照片不是正脸时，脸部特征的置信度乘以这个系数。 */
export const SIDE_FACE_FACTOR = 0.7;
/** 置信度不低于它才算「已识别」；低于它的值仍然返回（带着置信度），但提示用户确认。 */
export const RECOGNIZED_MIN_CONFIDENCE = 0.5;

export interface ExtractField {
  feature: string;
  many: boolean;
  observable: PhotoObservable;
  /** 看哪里、怎么答（vision.json 的 featureHints）。 */
  hint: string;
  /** 脸部特征：非正脸时降低置信度。 */
  face: boolean;
  atoms: { id: string; gloss: string }[];
}

export interface ExtractSpec {
  fields: ExtractField[];
  /** 「看清了，但不在列出的取值里」的取值名（词表的 residual）。 */
  residual: string;
  vocab: FeatureVocabulary;
}

const vocabCache = new WeakMap<SpeciesPack, FeatureVocabulary>();

/** 读取并校验物种包的特征词表；没有 features.json 时返回 null。 */
export function loadFeatureVocabulary(pack: SpeciesPack): FeatureVocabulary | null {
  if (!pack.parts.features) return null;
  const cached = vocabCache.get(pack);
  if (cached) return cached;
  const vocab = new FeatureVocabulary(parseFeatureSpec(pack.readJson("features.json"), `${pack.id}/features.json`));
  vocabCache.set(pack, vocab);
  return vocab;
}

/** 由词表与 vision.json 生成要问的特征清单；词表缺失返回 null（该物种由用户手选）。 */
export function buildExtractSpec(pack: SpeciesPack, config: ExtractConfig): ExtractSpec | null {
  const vocab = loadFeatureVocabulary(pack);
  if (!vocab) return null;
  const face = new Set(config.faceFeatures);
  const fields: ExtractField[] = vocab.extractable().map(({ feature, atoms }) => ({
    feature: feature.id,
    many: feature.cardinality === "many",
    observable: feature.photo_observable,
    hint: config.featureHints[feature.id] ?? "",
    face: face.has(feature.id),
    atoms: atoms.map((a) => ({ id: a.id, gloss: a.gloss ?? "" })),
  }));
  return fields.length ? { fields, residual: vocab.residual, vocab } : null;
}

function choices(field: ExtractField, spec: ExtractSpec): string[] {
  return [...field.atoms.map((a) => a.id), spec.residual, UNSEEN];
}

export function buildExtractPrompt(pack: SpeciesPack, spec: ExtractSpec): { system: string; user: string } {
  const target = pack.name;
  const lines = spec.fields.map((f) => {
    const values = f.atoms.map((a) => `「${a.id}」${a.gloss}`).join("；");
    return `- ${f.feature}${f.hint ? `（${f.hint}）` : ""}${f.many ? "，可多选" : ""}：${values}；「${spec.residual}」「${UNSEEN}」。`;
  });
  const system = [
    `你是${target}照片的特征观察员。只根据照片里看得见的内容判断，不要推测看不到的部位，不要编造。`,
    `要观察的是画面里最主要的那只${target}。`,
    "严格输出一个 JSON 对象，不要任何其他文字，不要代码围栏。每个特征一个同名字段，值必须是该特征给出的取值之一，一字不差；标了「可多选」的特征，值写成数组。",
    `- 「${spec.residual}」：看清了，但不属于列出的任何取值。「${UNSEEN}」：被遮挡、没拍到或拿不准。不要为了凑答案而硬选。`,
    `- 另有字段「${UNSURE_KEY}」：数组，列出你有答案但没有把握的特征名；都有把握就写空数组。`,
    "特征与取值：",
    ...lines,
  ].join("\n");
  return { system, user: `请观察这张照片，按要求输出 JSON，字段名为：${[...spec.fields.map((f) => f.feature), UNSURE_KEY].join("、")}。` };
}

/** 给 json_schema 模式用的 JSON Schema：每个特征的取值枚举来自词表，禁止多余键。 */
export function extractJsonSchema(spec: ExtractSpec): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const f of spec.fields) {
    const values = { type: "string", enum: choices(f, spec) };
    properties[f.feature] = f.many ? { type: "array", minItems: 1, items: values } : values;
  }
  properties[UNSURE_KEY] = { type: "array", items: { type: "string", enum: spec.fields.map((f) => f.feature) } };
  return {
    type: "object",
    additionalProperties: false,
    required: [...spec.fields.map((f) => f.feature), UNSURE_KEY],
    properties,
  };
}

export function buildExtractRequest(
  pack: SpeciesPack,
  spec: ExtractSpec,
  imageDataUrl: string,
  jsonMode: JsonMode,
  signal?: AbortSignal,
): ModelRequest {
  const { system, user } = buildExtractPrompt(pack, spec);
  return {
    purpose: "vision.extract",
    messages: [
      { role: "system", content: system },
      {
        role: "user",
        content: [
          { type: "image", dataUrl: imageDataUrl },
          { type: "text", text: user },
        ],
      },
    ],
    maxOutputTokens: EXTRACT_MAX_OUTPUT_TOKENS,
    temperature: 0,
    json: jsonMode === "schema" ? { mode: "schema", name: "feature_extraction", schema: extractJsonSchema(spec) } : { mode: jsonMode },
    timeoutMs: EXTRACT_TIMEOUT_MS,
    signal,
  };
}

export type DropReason = "out_of_vocab" | "not_offered" | "extra_value";

export interface Interpretation {
  items: FeatureItem[];
  /** ok：必看特征都已识别；partial：识别了一部分；manual：一个都没有。 */
  status: "ok" | "partial" | "manual";
  /** 模型答了「看不清」或根本没答的特征。 */
  unseen: string[];
  /** 被丢弃的取值（越界、没列出、一选一却给了多个）。 */
  dropped: { feature: string; value: string; reason: DropReason }[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * 把模型的回答变成 FeatureItem：别名归一到词表取值，越界值丢弃，置信度与 status 由规则算。
 * 回答不是 JSON 对象时返回 null（调用方重试）。
 */
export function interpretExtraction(raw: unknown, spec: ExtractSpec, opts: { frontal: boolean }): Interpretation | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const answer = raw as Record<string, unknown>;
  const unsure = new Set(strings(answer[UNSURE_KEY]));
  const items: FeatureItem[] = [];
  const unseen: string[] = [];
  const dropped: Interpretation["dropped"] = [];
  const recognized = new Set<string>();

  for (const f of spec.fields) {
    let confidence = unsure.has(f.feature) ? CONFIDENCE_UNSURE : CONFIDENCE_SURE;
    if (f.face && !opts.frontal) confidence *= SIDE_FACE_FACTOR;
    confidence = round2(confidence);

    const kept: string[] = [];
    for (const v of strings(answer[f.feature])) {
      if (v === UNSEEN) continue;
      const atom = spec.vocab.normalize(f.feature, v);
      if (atom === null) {
        dropped.push({ feature: f.feature, value: v, reason: "out_of_vocab" });
      } else if (atom !== spec.residual && !f.atoms.some((a) => a.id === atom)) {
        dropped.push({ feature: f.feature, value: v, reason: "not_offered" });
      } else if (kept.includes(atom)) {
        // 重复：忽略
      } else if (!f.many && kept.length >= 1) {
        dropped.push({ feature: f.feature, value: v, reason: "extra_value" });
      } else {
        kept.push(atom);
      }
    }
    if (kept.length === 0) {
      unseen.push(f.feature);
      continue;
    }
    for (const value of kept) items.push({ feature: f.feature, value, confidence, source: "model" });
    if (confidence >= RECOGNIZED_MIN_CONFIDENCE) recognized.add(f.feature);
  }

  const required = spec.fields.filter((f) => f.observable === "是");
  const status = items.length === 0 ? "manual" : required.every((f) => recognized.has(f.feature)) ? "ok" : "partial";
  return { items, status, unseen, dropped };
}

/** 取字符串或字符串数组里的非空字符串；其余当没答。 */
function strings(v: unknown): string[] {
  const list = Array.isArray(v) ? v : [v];
  return list.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim());
}

export interface ExtractDeps {
  model: ModelAdapter;
  jsonMode: JsonMode;
  signal?: AbortSignal;
}

/** 一次抽取请求（含重试）的结果：模型回答（已确认至少有一个词表内的取值），还没按脸朝向折算置信度。 */
export type ExtractAnswerOutcome =
  | { ok: true; answer: unknown; usage: ModelUsage | null; attempts: number }
  | { ok: false; failure: string; attempts: number };

export type ExtractOutcome =
  | { ok: true; interpretation: Interpretation; usage: ModelUsage | null; attempts: number }
  | { ok: false; failure: string; attempts: number };

const PERMANENT = new Set(["config", "not_found"]);

/**
 * 向模型要特征。模型不可用、超时、回答不是 JSON 对象、或一个有效取值都没有时重试一次；仍失败返回 ok=false。
 * 不依赖质检结果（脸朝向由 interpretExtraction 事后折算），所以可以和质检并行发出。调用方取消时抛 AbortError。
 */
export async function requestExtraction(
  deps: ExtractDeps,
  pack: SpeciesPack,
  spec: ExtractSpec,
  imageDataUrl: string,
): Promise<ExtractAnswerOutcome> {
  let failure = "unknown";
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (deps.signal?.aborted) throw abortError();
    try {
      const res = await deps.model.complete(buildExtractRequest(pack, spec, imageDataUrl, deps.jsonMode, deps.signal));
      const answer = safeJson(res.text);
      const probe = interpretExtraction(answer, spec, { frontal: true });
      if (probe && probe.items.length > 0) return { ok: true, answer, usage: res.usage, attempts: attempt };
      failure = probe ? "no_valid_value" : "invalid_answer";
    } catch (e) {
      if (!isModelError(e)) throw e;
      if (e.code === "aborted") throw abortError();
      failure = e.code;
      if (PERMANENT.has(e.code)) return { ok: false, failure, attempts: attempt };
    }
  }
  return { ok: false, failure, attempts: 2 };
}

/** requestExtraction 加按脸朝向折算置信度、算 status。失败时由调用方把状态记为 manual 交给用户手选。 */
export async function extractFeatures(
  deps: ExtractDeps,
  pack: SpeciesPack,
  spec: ExtractSpec,
  imageDataUrl: string,
  opts: { frontal: boolean },
): Promise<ExtractOutcome> {
  const r = await requestExtraction(deps, pack, spec, imageDataUrl);
  if (!r.ok) return r;
  return { ok: true, interpretation: interpretExtraction(r.answer, spec, opts)!, usage: r.usage, attempts: r.attempts };
}
