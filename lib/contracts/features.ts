import { z } from "zod";
import { modelInfoSchema, schemaVersionSchema, speciesIdSchema } from "./common";

/** 照片质检不通过的原因码。界面文案按 `photo.reason.<code>` 取键。要增减走 contract 标签的 PR。 */
export const PHOTO_REASONS = [
  "not_target", // 不是目标物种
  "multiple_subjects", // 画面里不止一只
  "person_in_frame", // 有人入镜
  "too_small", // 主体太小
  "blurry", // 不清晰
  "not_frontal", // 不是正脸
  "unsafe_content", // 模型自检判定不宜内容（失败即关闭）
  "unreadable", // 无法解码或不是图片
  "check_unavailable", // 质检或自检超时、模型不可用（失败即关闭）
] as const;
export const photoReasonSchema = z.enum(PHOTO_REASONS);
export type PhotoReason = z.infer<typeof photoReasonSchema>;

/**
 * ok：全部可抽取特征都识别了；
 * partial：识别了一部分，其余请用户确认；
 * manual：没有照片或识别失败，由用户手选；
 * rejected：照片被拒（质检不过或不宜内容），仍可手选。
 */
export const FEATURE_STATUSES = ["ok", "partial", "manual", "rejected"] as const;

export const featureItemSchema = z.strictObject({
  /** 特征名与取值必须属于该物种的特征词表（species/<id>/features.json）。 */
  feature: z.string().min(1),
  value: z.string().min(1),
  /** 0 到 1；用户手选的为 1。 */
  confidence: z.number().min(0).max(1),
  source: z.enum(["model", "user"]),
});
export type FeatureItem = z.infer<typeof featureItemSchema>;

export const photoQualitySchema = z.strictObject({
  isTarget: z.boolean(),
  single: z.boolean(),
  frontal: z.boolean(),
  sharp: z.boolean(),
  safe: z.boolean(),
  reasons: z.array(photoReasonSchema),
});
export type PhotoQuality = z.infer<typeof photoQualitySchema>;

export const featuresSchema = z.strictObject({
  schemaVersion: schemaVersionSchema,
  species: speciesIdSchema,
  status: z.enum(FEATURE_STATUSES),
  /** 没有分析过照片（直接手选）时为 null。 */
  quality: photoQualitySchema.nullable(),
  features: z.array(featureItemSchema),
  model: modelInfoSchema,
});
export type FeaturesJSON = z.infer<typeof featuresSchema>;

/** 用户手改特征：全量替换，提交的就是最终清单。 */
export const featureSelectionSchema = z.strictObject({
  feature: z.string().min(1),
  value: z.string().min(1),
});
export const featuresEditRequestSchema = z.strictObject({
  features: z.array(featureSelectionSchema).max(64),
});
export type FeaturesEditRequest = z.infer<typeof featuresEditRequestSchema>;
