// hepan.json 的校验。只在服务端与测试里用（带 zod）。
import { z } from "zod";
import { HEPAN_COPY_KEYS } from "./types";

const text = z.string().trim().min(1);
const relation = z.strictObject({ title: text, comment: text });
const question = z.strictObject({ text, options: z.tuple([text, text]) });

export const hepanSchema = z.strictObject({
  schemaVersion: z.literal(1),
  species: text,
  copy: z.strictObject(Object.fromEntries(HEPAN_COPY_KEYS.map((k) => [k, text])) as Record<(typeof HEPAN_COPY_KEYS)[number], typeof text>),
  pillarNames: z.strictObject({ year: text, day: text }),
  relations: z.strictObject({ 冲: relation, 合: relation, 刑: relation, 害: relation, 破: relation, none: relation }),
  yields: z.strictObject({
    same: text,
    template: text.refine((s) => s.includes("{first}") && s.includes("{second}"), "要带 {first} 和 {second}"),
  }),
  social: z.strictObject({ bothFirst: text, mixed: text, bothSecond: text }),
  seats: z.strictObject({
    titles: z.strictObject({ first: text, last: text, middle: z.array(text).length(3) }),
    questions: z.array(question).min(1).max(5),
  }),
});
