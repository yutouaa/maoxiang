import { z } from "zod";
import { chartSchema } from "./chart";
import { isoDateTimeSchema } from "./common";
import { featuresSchema } from "./features";
import { loreResultSchema } from "./lore";
import { resultIdSchema } from "./record";

// 路径与常量放在不依赖 zod 的 api-paths.ts（浏览器端请求代码直接从那里取）；这里重新导出，对外名字不变。
export * from "./api-paths";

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
