import {
  PHOTO_ACCEPTED_TYPES,
  SCHEMA_VERSION,
  type Clock,
  type FeaturesJSON,
  type ModelAdapter,
  type PhotoInput,
  type PhotoQuality,
  type PhotoReason,
  type VisionAdapter,
} from "@/lib/contracts";
import { getSpeciesPack } from "@/lib/species";
import { buildExtractSpec, interpretExtraction, requestExtraction, type ExtractAnswerOutcome } from "./extract";
import { inspectPhoto, type JsonMode } from "./inspect";
import { loadVisionFile } from "./pack";
import { sanitizePhoto } from "./sanitize";

export { inspectPhoto, judgeInspection, buildInspectPrompt, buildInspectRequest } from "./inspect";
export type { InspectAnswer, InspectJudgement, InspectOutcome, JsonMode } from "./inspect";
export { buildExtractPrompt, buildExtractRequest, buildExtractSpec, extractFeatures, interpretExtraction, requestExtraction } from "./extract";
export type { ExtractOutcome, ExtractSpec, Interpretation } from "./extract";
export { loadVisionFile, visionFileSchema } from "./pack";
export { sanitizePhoto, MAX_INPUT_PIXELS, MAX_LONG_EDGE } from "./sanitize";
export type { SanitizeResult } from "./sanitize";
export type { VisionFile } from "./pack";

export interface VisionAdapterDeps {
  /** 看图模型（用 VISION_* 配置的 ModelAdapter，推理开关由适配器按 VISION_REASONING 处理）。 */
  model: ModelAdapter;
  clock: Clock;
  /** 图像输入的 JSON 约束方式，对应 VISION_JSON_MODE；缺省 object。 */
  jsonMode?: JsonMode;
  /**
   * 默认并行：质检与抽取同时发出，延迟约为两者中较慢的一个；代价是被拒的照片也多花一次抽取的 token，
   * 质检一旦拒绝就取消在途的抽取。设为 true 则先质检、通过后再抽取，更省 token、更慢。
   */
  sequential?: boolean;
}

/** 质检没能完成（模型不可用、超时、回答不合格式）：失败即关闭，各项都不下结论，safe 记为 false。 */
const UNVERIFIED_QUALITY: PhotoQuality = {
  isTarget: false,
  single: false,
  frontal: false,
  sharp: false,
  safe: false,
  reasons: ["check_unavailable"],
};

function rejected(species: string, quality: PhotoQuality, model: FeaturesJSON["model"]): FeaturesJSON {
  return { schemaVersion: SCHEMA_VERSION, species, status: "rejected", quality, features: [], model };
}

function reject(species: string, reason: PhotoReason, model: FeaturesJSON["model"]): FeaturesJSON {
  const quality: PhotoQuality = { isTarget: true, single: true, frontal: true, sharp: true, safe: true, reasons: [reason] };
  return rejected(species, quality, model);
}

export function createVisionAdapter(deps: VisionAdapterDeps): VisionAdapter {
  const jsonMode = deps.jsonMode ?? "object";
  return {
    async analyze(species: string, photo: PhotoInput, opts?: { signal?: AbortSignal }): Promise<FeaturesJSON> {
      const pack = getSpeciesPack(species);
      const config = loadVisionFile(pack);
      const promptVersion = config?.promptVersion ?? "none";
      const model = { provider: deps.model.info.provider, name: deps.model.info.model, promptVersion };

      // 该物种还没有照片识别的素材：直接交给用户手选。
      if (!config) {
        return { schemaVersion: SCHEMA_VERSION, species, status: "manual", quality: null, features: [], model };
      }
      if (!(PHOTO_ACCEPTED_TYPES as readonly string[]).includes(photo.mimeType) || photo.bytes.byteLength === 0) {
        return reject(species, "unreadable", model);
      }

      // 解码再编码：去掉元数据（含 GPS）、转正、限像素、缩到长边 1280 以内；发给模型的是处理后的字节。
      const clean = await sanitizePhoto(photo);
      if (!clean.ok) return reject(species, "unreadable", model);
      const dataUrl = `data:${clean.photo.mimeType};base64,${Buffer.from(clean.photo.bytes).toString("base64")}`;
      const spec = config.extract ? buildExtractSpec(pack, config.extract) : null;

      // 抽取的在途请求：质检拒绝或调用方取消时一并取消。这个 Promise 永不 reject，错误作为值带回，避免未处理的拒绝。
      const extraction = new AbortController();
      const onCallerAbort = () => extraction.abort();
      opts?.signal?.addEventListener("abort", onCallerAbort, { once: true });
      type Settled = { done: ExtractAnswerOutcome } | { threw: unknown };
      const startExtraction = (): Promise<Settled> | null =>
        spec
          ? requestExtraction({ model: deps.model, jsonMode, signal: extraction.signal }, pack, spec, dataUrl).then(
              (done): Settled => ({ done }),
              (threw): Settled => ({ threw }),
            )
          : null;
      let pending = deps.sequential ? null : startExtraction();

      try {
        const outcome = await inspectPhoto({ model: deps.model, jsonMode, signal: opts?.signal }, pack, config.inspect, dataUrl);
        if (!outcome.ok) return rejected(species, UNVERIFIED_QUALITY, model);
        if (!outcome.judgement.accepted) return rejected(species, outcome.judgement.quality, model);
        const quality = outcome.judgement.quality;

        // 该物种没配抽取（没有特征词表或 vision.json 没写 extract）：质检通过后交给用户手选。
        if (!spec) return { schemaVersion: SCHEMA_VERSION, species, status: "manual", quality, features: [], model };

        pending ??= startExtraction();
        const settled = await pending!;
        if ("threw" in settled) throw settled.threw;
        // 抽取失败不拒绝照片：质检已经过了，只是识别不出来，交给用户手选。
        if (!settled.done.ok) return { schemaVersion: SCHEMA_VERSION, species, status: "manual", quality, features: [], model };
        const r = interpretExtraction(settled.done.answer, spec, { frontal: quality.frontal })!;
        return { schemaVersion: SCHEMA_VERSION, species, status: r.status, quality, features: r.items, model };
      } finally {
        // 无论怎样离开，都取消还在飞的抽取请求，并摘掉监听。
        extraction.abort();
        opts?.signal?.removeEventListener("abort", onCallerAbort);
      }
    },
  };
}
