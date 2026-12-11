import { z } from "zod";
import { modelInfoSchema, schemaVersionSchema, speciesIdSchema } from "./common";

export const SECTION_KEYS = ["overview", "face", "year", "month"] as const;
export const sectionKeySchema = z.enum(SECTION_KEYS);
export type SectionKey = z.infer<typeof sectionKeySchema>;

export const BASES = ["classic", "derived"] as const;

/**
 * 一段文字。basis：classic 有古籍引文为据；derived 是据五行生克的推演。没有引文的块只能是 derived。
 * text 里的「」只由代码在替换占位符 〔引:id〕 时产生；模型正文不会出现「」，T5 的 critic 负责拦。
 */
export const readingBlockSchema = z.strictObject({
  text: z.string().min(1),
  basis: z.enum(BASES),
  /** 本块引用的条文编号，按出现顺序；derived 块为空数组。 */
  citeIds: z.array(z.string()),
});
export type ReadingBlock = z.infer<typeof readingBlockSchema>;

export const readingSectionSchema = z.strictObject({
  key: sectionKeySchema,
  title: z.string().min(1),
  blocks: z.array(readingBlockSchema).min(1),
});

export const readingCitationSchema = z.strictObject({
  id: z.string().min(1),
  /** 逐字取自古籍数据。 */
  quote: z.string().min(1),
  book: z.string(),
  layer: z.string(),
  marker: z.string().nullable().optional(),
});

export const DEGRADE_REASONS = ["model_error", "timeout", "critic", "budget"] as const;
export const degradeReasonSchema = z.enum(DEGRADE_REASONS);
export type DegradeReason = z.infer<typeof degradeReasonSchema>;

export const readingSchema = z
  .strictObject({
    schemaVersion: schemaVersionSchema,
    species: speciesIdSchema,
    /** rules 表示由规则条文与短语库生成（降级或预算用尽）。 */
    generatedBy: z.enum(["llm", "rules"]),
    /** 降级原因；generatedBy 为 llm 时为 null。 */
    degradedReason: degradeReasonSchema.nullable(),
    sections: z.array(readingSectionSchema).min(1),
    citations: z.array(readingCitationSchema),
    critic: z.strictObject({
      passed: z.boolean(),
      retried: z.boolean(),
      violations: z.array(z.string()),
    }),
    model: modelInfoSchema,
  })
  .superRefine((r, ctx) => {
    const known = new Set(r.citations.map((c) => c.id));
    r.sections.forEach((s, si) =>
      s.blocks.forEach((b, bi) => {
        if (b.basis === "derived" && b.citeIds.length > 0) {
          ctx.addIssue({ code: "custom", path: ["sections", si, "blocks", bi], message: "推演块不能带引文" });
        }
        if (b.basis === "classic" && b.citeIds.length === 0) {
          ctx.addIssue({ code: "custom", path: ["sections", si, "blocks", bi], message: "古籍块必须带引文" });
        }
        for (const id of b.citeIds) {
          if (!known.has(id)) {
            ctx.addIssue({ code: "custom", path: ["sections", si, "blocks", bi], message: `引用了不存在的条文 ${id}` });
          }
        }
      }),
    );
    if (r.generatedBy === "llm" && r.degradedReason !== null) {
      ctx.addIssue({ code: "custom", path: ["degradedReason"], message: "llm 生成的解读不应有降级原因" });
    }
    if (r.generatedBy === "rules" && r.degradedReason === null) {
      ctx.addIssue({ code: "custom", path: ["degradedReason"], message: "规则版必须写明降级原因" });
    }
  });
export type ReadingJSON = z.infer<typeof readingSchema>;

/** 取出文本里全部「」包住的片段（代码插入的引文原文）。 */
export function quotedSpans(text: string): string[] {
  return [...text.matchAll(/「([^」]*)」/g)].map((m) => m[1]);
}

/**
 * 检查解读里引文的不变式，返回违规描述（空数组为合规）。T5、T2、编排层的测试共用：
 * - 每个 classic 块文本里「」片段，恰好依次等于 citeIds 对应条文的 quote（逐字）；
 * - derived 块文本里不得有「」；
 * - 文本里不得残留 〔引: 占位符。
 */
export function checkReadingInvariants(reading: ReadingJSON): string[] {
  const quoteById = new Map(reading.citations.map((c) => [c.id, c.quote]));
  const problems: string[] = [];
  reading.sections.forEach((section) =>
    section.blocks.forEach((block, bi) => {
      const at = `${section.key} 第 ${bi + 1} 块`;
      if (block.text.includes("〔引:") || block.text.includes("〔引：")) problems.push(`${at}残留引文占位符`);
      const spans = quotedSpans(block.text);
      if (block.basis === "derived") {
        if (spans.length > 0) problems.push(`${at}是推演块，不应含「」引文`);
        return;
      }
      const expected = block.citeIds.map((id) => quoteById.get(id));
      if (spans.length !== expected.length || spans.some((s, i) => s !== expected[i])) {
        problems.push(`${at}的「」引文与 citeIds 对应的原文不一致`);
      }
    }),
  );
  return problems;
}
