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

export const visionFileSchema = z.strictObject({
  schemaVersion: schemaVersionSchema,
  /** 提示词版本：改提示词必须改它，写进 FeaturesJSON.model.promptVersion，评测与回放按它对账。 */
  promptVersion: z.string().min(1),
  inspect: inspectConfigSchema,
});
export type VisionFile = z.infer<typeof visionFileSchema>;

/** 读取并校验物种包里的 vision.json；没有这个文件时返回 null（该物种暂不支持照片识别，由用户手选）。 */
export function loadVisionFile(pack: SpeciesPack): VisionFile | null {
  if (!pack.parts.vision) return null;
  return pack.readJson("vision.json", visionFileSchema);
}
