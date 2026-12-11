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
import { inspectPhoto, type JsonMode } from "./inspect";
import { loadVisionFile } from "./pack";

export { inspectPhoto, judgeInspection, buildInspectPrompt, buildInspectRequest } from "./inspect";
export type { InspectAnswer, InspectJudgement, InspectOutcome, JsonMode } from "./inspect";
export { loadVisionFile, visionFileSchema } from "./pack";
export type { VisionFile } from "./pack";

export interface VisionAdapterDeps {
  /** 看图模型（用 VISION_* 配置的 ModelAdapter，推理开关由适配器按 VISION_REASONING 处理）。 */
  model: ModelAdapter;
  clock: Clock;
  /** 图像输入的 JSON 约束方式，对应 VISION_JSON_MODE；缺省 object。 */
  jsonMode?: JsonMode;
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

      const dataUrl = `data:${photo.mimeType};base64,${Buffer.from(photo.bytes).toString("base64")}`;
      const outcome = await inspectPhoto({ model: deps.model, jsonMode, signal: opts?.signal }, pack, config.inspect, dataUrl);
      if (!outcome.ok) return rejected(species, UNVERIFIED_QUALITY, model);
      if (!outcome.judgement.accepted) return rejected(species, outcome.judgement.quality, model);

      // 特征抽取（T4-4）尚未接入：质检通过后先交给用户手选。
      return { schemaVersion: SCHEMA_VERSION, species, status: "manual", quality: outcome.judgement.quality, features: [], model };
    },
  };
}
