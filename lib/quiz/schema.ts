// quiz.json 的校验。只在服务端用。
import { z } from "zod";
import { schemaVersionSchema, speciesIdSchema } from "@/lib/contracts";
import type { Quiz, QuizCopy } from "./types";

const text = z.string().min(1);
const pair = z.tuple([text, text]);

const COPY_KEYS = [
  "title", "intro", "description", "note", "homeEntry", "homeNote", "nameLabel", "namePlaceholder", "fallbackName", "start", "previous",
  "progress", "resultHeadline", "certificateBrand", "certificateTitle", "certificateLead", "certificateSeal", "witnessRight", "witnessLeft", "certificateNote", "scan", "serial", "generating",
  "failed", "retry", "save", "share", "retake", "toChart", "loginRequired", "login", "imageAlt", "photoLabel", "photoHint",
] as const satisfies readonly (keyof QuizCopy)[];

const copySchema = z.strictObject(Object.fromEntries(COPY_KEYS.map((k) => [k, text])) as Record<(typeof COPY_KEYS)[number], typeof text>);

export const quizSchema: z.ZodType<Quiz> = z
  .strictObject({
    schemaVersion: schemaVersionSchema,
    species: speciesIdSchema,
    copy: copySchema,
    axes: z
      .array(z.strictObject({ key: text, label: text, letters: z.tuple([z.string().length(1), z.string().length(1)]), poles: pair, tags: pair.optional(), art: pair.optional() }))
      .length(4),
    questions: z.array(z.strictObject({ axis: text, text, options: pair })).min(4),
    types: z.record(z.string(), z.strictObject({ title: text, comment: text })),
  })
  .superRefine((quiz, ctx) => {
    const keys = quiz.axes.map((a) => a.key);
    if (new Set(keys).size !== keys.length) ctx.addIssue({ code: "custom", path: ["axes"], message: "维度键重复" });
    const letters = quiz.axes.flatMap((a) => a.letters);
    if (new Set(letters).size !== letters.length) ctx.addIssue({ code: "custom", path: ["axes"], message: "字母重复" });
    quiz.questions.forEach((q, i) => {
      if (!keys.includes(q.axis)) ctx.addIssue({ code: "custom", path: ["questions", i, "axis"], message: `没有这个维度：${q.axis}` });
    });
    for (const key of keys) {
      const n = quiz.questions.filter((q) => q.axis === key).length;
      if (n % 2 !== 1) ctx.addIssue({ code: "custom", path: ["questions"], message: `维度 ${key} 的题数必须是单数（现在 ${n}），否则会平手` });
    }
    const codes = quiz.axes.reduce<string[]>((acc, a) => acc.flatMap((prefix) => a.letters.map((l) => prefix + l)), [""]);
    for (const code of codes) {
      if (!quiz.types[code]) ctx.addIssue({ code: "custom", path: ["types"], message: `缺少类型 ${code}` });
    }
    for (const code of Object.keys(quiz.types)) {
      if (!codes.includes(code)) ctx.addIssue({ code: "custom", path: ["types", code], message: `多余的类型 ${code}` });
    }
  });
