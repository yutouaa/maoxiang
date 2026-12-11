import { z } from "zod";
import { schemaVersionSchema } from "@/lib/contracts";
import type { SpeciesPack } from "@/lib/species";

/**
 * species/<id>/vision.json（T4 维护）：该物种照片识别用的提示词素材与参数。
 * 业务代码一律从这里取，不写物种字面量；换物种只改数据。
 */
export const inspectConfigSchema = z.strictObject({
  /**
   * 补充给质检提示词的要点：怎么区分目标物种与容易混淆的东西（毛色、耳形、体态等）。
   * 可以为空串；不要写物种之外的规则。
   */
  subjectHint: z.string(),
});

export const extractConfigSchema = z.strictObject({
  /**
   * 每个可抽取特征一句「看哪里、怎么答」的提示，键是特征名（species/<id>/features.json 的 id）。
   * 取值的白话描述不在这里，取自 features.json 的 gloss。
   */
  featureHints: z.record(z.string(), z.string().min(1)),
  /** 脸部特征：照片不是正脸时降低这些特征的置信度。 */
  faceFeatures: z.array(z.string().min(1)),
});

export const visionFileSchema = z.strictObject({
  schemaVersion: schemaVersionSchema,
  /** 提示词版本：改提示词必须改它，写进 FeaturesJSON.model.promptVersion，评测与回放按它对账。 */
  promptVersion: z.string().min(1),
  inspect: inspectConfigSchema,
  /** 缺省表示该物种只做质检，通过后交给用户手选特征。 */
  extract: extractConfigSchema.optional(),
});
export type VisionFile = z.infer<typeof visionFileSchema>;

/** 读取并校验物种包里的 vision.json；没有这个文件时返回 null（该物种暂不支持照片识别，由用户手选）。 */
export function loadVisionFile(pack: SpeciesPack): VisionFile | null {
  if (!pack.parts.vision) return null;
  return pack.readJson("vision.json", visionFileSchema);
}
