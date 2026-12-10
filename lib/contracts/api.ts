import { z } from "zod";
import { chartSchema } from "./chart";
import { isoDateTimeSchema } from "./common";
import { featuresSchema } from "./features";
import { loreResultSchema } from "./lore";
import { resultIdSchema } from "./record";

/**
 * 编排 API（app/api/[species]/…）。流程三步：
 * 1. POST   /api/{species}/readings               建草稿并排盘，立刻返回盘面
 * 2. POST   /api/{species}/readings/{id}/photo    （可选）上传照片，返回识别结果；质检不过也是 200，status 为 rejected
 * 3. PUT    /api/{species}/readings/{id}/features 用户手改特征（全量替换）
 * 4. POST   /api/{species}/readings/{id}/reading  生成解读，NDJSON 事件流；已完成的记录再 POST 会重放，不再调模型
 * 5. GET    /api/{species}/readings/{id}          取记录（刷新恢复、结果页、分享页）
 * 6. DELETE /api/{species}/readings/{id}          凭 header X-Delete-Token 删除，成功 204
 */
export const API_PATHS = {
  create: (species: string) => `/api/${species}/readings`,
  photo: (species: string, id: string) => `/api/${species}/readings/${id}/photo`,
  features: (species: string, id: string) => `/api/${species}/readings/${id}/features`,
  reading: (species: string, id: string) => `/api/${species}/readings/${id}/reading`,
  record: (species: string, id: string) => `/api/${species}/readings/${id}`,
} as const;

/** 结果页与分享链接：只带结果编号，不带生日。 */
export function resultPath(species: string, id: string): string {
  return `/${species}/r/${id}`;
}

export const DELETE_TOKEN_HEADER = "x-delete-token";
export const PHOTO_FIELD = "photo";
/** 服务端接受的照片类型；前端统一重编码为 JPEG 再上传。 */
export const PHOTO_ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/** 服务端照片大小上限（字节）。前端压缩目标 ≤ 500 KB，这里留余量。 */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

/** 1. 创建：请求体是 PetInput（见 pet.ts），响应如下。 */
export const createReadingResponseSchema = z.strictObject({
  id: resultIdSchema,
  /** 删除凭证，只在此刻返回一次，服务端只存哈希。 */
  deleteToken: z.string().min(16),
  expiresAt: isoDateTimeSchema,
  chart: chartSchema,
});
export type CreateReadingResponse = z.infer<typeof createReadingResponseSchema>;

/** 3. 手改特征：请求体见 features.ts 的 featuresEditRequestSchema。 */
export const featuresEditResponseSchema = z.strictObject({
  features: featuresSchema,
  lore: loreResultSchema,
});
export type FeaturesEditResponse = z.infer<typeof featuresEditResponseSchema>;
