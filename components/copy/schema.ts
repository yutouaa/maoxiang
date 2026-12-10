import { z } from "zod";

/**
 * species/<id>/copy.json 的结构。页面文案只从这里取，页面代码里不写物种字面量。
 * 带 {name} 形式的占位符由 fill() 替换。随任务推进只增不删字段（T2-3、T2-4 会补 result、info）。
 */
const text = z.string().min(1);

const mode = z.object({ label: text, hint: text });

export const copySchema = z.object({
  schemaVersion: z.literal(1),
  species: text,
  /** 物种称呼，如页头小字 */
  name: text,
  home: z.object({ enter: text, desc: text, sources: z.array(text).min(1) }),
  input: z.object({
    title: text,
    intro: text,
    steps: z.array(z.object({ n: text, title: text, body: text })).length(3),
    name: z.object({ label: text, placeholder: text, hint: text }),
    sex: z.object({
      label: text,
      options: z.object({ male: text, female: text, unknown: text }),
    }),
    birth: z.object({
      label: text,
      modes: z.object({ exact: mode, year_month: mode, adoption: mode }),
      birthDate: text,
      birthYearMonth: text,
      homeDate: text,
      year: text,
      month: text,
      day: text,
      pickYear: text,
      pickMonth: text,
      pickDay: text,
    }),
    noHour: z.object({ summary: text, body: text }),
    photo: z.object({
      label: text,
      hint: text,
      choose: text,
      capture: text,
      remove: text,
      processing: text,
      ready: text,
      previewAlt: text,
      sizeNote: text,
    }),
    photoErrors: z.object({
      not_image: text,
      unsupported: text,
      too_large: text,
      decode_failed: text,
      encode_failed: text,
    }),
    errors: z.object({
      name_empty: text,
      name_too_long: text,
      birth_missing: text,
      birth_year_month_missing: text,
      birth_invalid: text,
      birth_future: text,
      birth_too_old: text,
      home_missing: text,
      home_invalid: text,
      home_future: text,
      home_before_birth: text,
      home_too_old: text,
    }),
    submit: text,
    submitting: text,
    submitFailed: text,
    formErrorsSummary: text,
  }),
});

export type SpeciesCopy = z.infer<typeof copySchema>;
