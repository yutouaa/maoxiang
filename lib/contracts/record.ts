import { z } from "zod";
import { chartSchema } from "./chart";
import { isoDateTimeSchema, schemaVersionSchema, speciesIdSchema } from "./common";
import { featuresSchema } from "./features";
import { loreResultSchema } from "./lore";
import { birthModeSchema, nameSchema, sexSchema } from "./pet";
import { readingSchema } from "./reading";

/** 结果编号：匿名、不可猜（nanoid）。 */
export const resultIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,40}$/, "结果编号不合法");

/** 对外展示的输入：不含生日（隐私）。盘面里的三柱已足够展示。 */
export const publicInputSchema = z.strictObject({
  name: nameSchema,
  sex: sexSchema,
  mode: birthModeSchema,
});
export type PublicInput = z.infer<typeof publicInputSchema>;

export const RECORD_STATUSES = ["draft", "ready"] as const;

/** GET /api/{species}/readings/{id}：结果页、分享页、刷新恢复都用它。 */
export const readingRecordSchema = z.strictObject({
  schemaVersion: schemaVersionSchema,
  species: speciesIdSchema,
  id: resultIdSchema,
  /** draft：已排盘，解读未完成；ready：解读已完成（含降级版）。 */
  status: z.enum(RECORD_STATUSES),
  createdAt: isoDateTimeSchema,
  expiresAt: isoDateTimeSchema,
  input: publicInputSchema,
  chart: chartSchema,
  features: featuresSchema.nullable(),
  lore: loreResultSchema.nullable(),
  reading: readingSchema.nullable(),
});
export type ReadingRecord = z.infer<typeof readingRecordSchema>;
