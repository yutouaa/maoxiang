import { z } from "zod";
import type { ReadingSectionKey, Tone } from "./types";

const lines = z.array(z.string().min(1)).min(1);

const SectionPrompt = z
  .object({
    title: z.string().min(1),
    paragraphs: z.string().min(1),
    chars: z.number().int().positive(),
    task: z.string().min(1),
  })
  .strict();

/** 规则版（不调模型）用的固定文字。 */
const RulesCopy = z
  .object({
    promptVersion: z.string().min(1),
    /** 每一节推演文字的结尾。 */
    derivedNote: z.string().min(1),
    /** 描述识别到的特征时的开头，如「所见：」。 */
    seen: z.string().min(1),
    /** 没有相合条文时说的话。 */
    noLore: z.string().min(1),
    /** 引条文的引导词：「《书名》」后面接它，再接「：」。 */
    quoteLead: z.string().min(1),
    weakLead: z.string().min(1),
  })
  .strict();

const PromptsSchema = z.object({
  schemaVersion: z.literal(1),
  $comment: z.string().optional(),
  promptVersion: z.string().min(1),
  terms: z.object({
    animal: z.string().min(1),
    sex: z.object({ male: z.string(), female: z.string(), unknown: z.string() }).strict(),
  }),
  tones: z.object({ classical: z.string().min(1), plain: z.string().min(1) }).strict(),
  system: lines,
  sections: z.object({ overview: SectionPrompt, face: SectionPrompt, year: SectionPrompt, month: SectionPrompt }).strict(),
  rules: RulesCopy,
});

export type PromptSet = z.infer<typeof PromptsSchema>;

export function parsePrompts(data: unknown, label = "prompts.json"): PromptSet {
  const r = PromptsSchema.safeParse(data);
  if (!r.success) {
    const detail = r.error.issues.map((i) => `${i.path.join(".") || "/"}：${i.message}`).join("\n");
    throw new Error(`${label} 校验失败：\n${detail}`);
  }
  return r.data;
}

/** 把 {{变量}} 换成值；模板里出现没提供的变量就报错，免得把花括号发给模型。 */
export function renderTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    if (!(key in vars)) throw new Error(`提示词模板缺少变量：${key}`);
    return String(vars[key]);
  });
}

export function renderSystemPrompt(prompts: PromptSet, tone: Tone): string {
  const vars = { animal: prompts.terms.animal, toneRule: prompts.tones[tone] };
  return prompts.system.map((l) => renderTemplate(l, vars)).join("\n");
}

export function sectionTitle(prompts: PromptSet, key: ReadingSectionKey): string {
  return prompts.sections[key].title;
}
