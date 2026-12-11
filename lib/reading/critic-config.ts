import { z } from "zod";

const words = z.array(z.string().min(1));

const CriticConfigSchema = z.object({
  schemaVersion: z.literal(1),
  $comment: z.string().optional(),
  limits: z
    .object({
      /** 一节字数下限 = 目标字数 × 此比例。 */
      minCharsRatio: z.number().positive().max(1),
      /** 一节字数上限 = 目标字数 × 此比例。 */
      maxCharsRatio: z.number().min(1),
      maxCitesPerParagraph: z.number().int().min(1),
      /** 与任一古籍条文连续相同达到这个字数，就算复述了原文。 */
      quoteGram: z.number().int().min(4),
      /** 流式半截文字检查时，留出末尾这么多字不查（可能是没写完的词）。 */
      partialTail: z.number().int().min(0),
    })
    .strict(),
  metaWords: words,
  hedgeWords: words.min(1),
  classicClaimWords: words,
  titleContext: words,
  featureClaimIgnore: words,
  /** 含有特征词的常见成语，不当作毛色或相貌的断言（如「黑白分明」）。 */
  featureIdioms: words,
});

export type CriticConfig = Omit<z.infer<typeof CriticConfigSchema>, "$comment" | "schemaVersion">;

export function parseCriticConfig(data: unknown, label = "critic.json"): CriticConfig {
  const r = CriticConfigSchema.safeParse(data);
  if (!r.success) {
    const detail = r.error.issues.map((i) => `${i.path.join(".") || "/"}：${i.message}`).join("\n");
    throw new Error(`${label} 校验失败：\n${detail}`);
  }
  const { $comment: _c, schemaVersion: _s, ...rest } = r.data;
  void _c;
  void _s;
  return rest;
}
