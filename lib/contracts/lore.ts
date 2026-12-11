import { z } from "zod";
import { schemaVersionSchema, speciesIdSchema } from "./common";

export const POLARITIES = ["褒", "贬", "中性", "无法判定"] as const;
export const polaritySchema = z.enum(POLARITIES);
export type Polarity = z.infer<typeof polaritySchema>;

export const loreConditionSchema = z.object({
  feature: z.string(),
  value: z.string(),
  photo_observable: z.enum(["是", "部分", "否"]).optional(),
});

/**
 * 古籍条目：字段见 species/cat/lore/schema.json 与《计划书-猫苑猫乘形相毛色结构化》第 4 节。
 * 书名、门类、来源层级、标记各物种不同，这里只当字符串，具体枚举由各物种的 lore/schema.json 校验（T5-1）。
 * 加载时按所在物种目录补 species。数据文件本身没有 species 与 schemaVersion，所以条目不是「顶层 JSON 契约」。
 */
export const loreEntrySchema = z.object({
  id: z.string().min(1),
  species: speciesIdSchema,
  book: z.string(),
  juan: z.string(),
  men: z.string(),
  scope: z.string(),
  para_id: z.number().int(),
  char_start: z.number().int(),
  char_end: z.number().int(),
  entry_name: z.string().nullish(),
  /** 原文，逐字。站内展示只用它，任何环节不得改动。 */
  quote: z.string().min(1),
  judgment_quote: z.string().nullish(),
  source_layer: z.string(),
  source_marker: z.string().nullish(),
  attributed_to: z.string().nullish(),
  cited_book: z.string().nullish(),
  conditions: z.array(loreConditionSchema),
  polarity: polaritySchema,
  related_ids: z.array(z.string()).optional(),
  kanxiang_paraphrase: z.record(z.string(), z.unknown()).nullish(),
  flags: z.array(z.string()),
  site_hidden: z.boolean().optional(),
});
export type LoreEntry = z.infer<typeof loreEntrySchema>;

export const citationSchema = z.strictObject({
  book: z.string(),
  /** 来源层级，如「相猫经原文」「黄汉按语」。 */
  layer: z.string(),
  /** 引书、转述人等标记，没有则 null。 */
  marker: z.string().nullable(),
});

/** 一次匹配的命中。只含「可展示集」里的条文（隐藏与贬义条目在加载层就被过滤）。 */
export const loreHitSchema = z.strictObject({
  entryId: z.string().min(1),
  /** full：条件全满足；partial：部分满足。 */
  strength: z.enum(["full", "partial"]),
  matched: z.array(z.strictObject({ feature: z.string(), value: z.string() })),
  /** 逐字取自数据。 */
  quote: z.string().min(1),
  citation: citationSchema,
  polarity: polaritySchema,
});
export type LoreHit = z.infer<typeof loreHitSchema>;

/** lore 事件与记录里的载荷。 */
export const loreResultSchema = z.strictObject({
  schemaVersion: schemaVersionSchema,
  species: speciesIdSchema,
  hits: z.array(loreHitSchema),
});
export type LoreResult = z.infer<typeof loreResultSchema>;
