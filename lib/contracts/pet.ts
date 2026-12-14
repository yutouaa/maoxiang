import { z } from "zod";
import { schemaVersionSchema, speciesIdSchema } from "./common";
import { MAX_BIRTH_YEAR, MIN_BIRTH_YEAR, NAME_MAX_LENGTH } from "./pet-limits";

export const SEXES = ["male", "female", "unknown"] as const;
export const sexSchema = z.enum(SEXES);
export type Sex = z.infer<typeof sexSchema>;

/**
 * 生日三种模式：
 * - exact：精确日期，三柱都按生日；
 * - year_month：只知年月，年柱月柱按当月 15 日，日柱用到家日代用；
 * - adoption：不知生日，三柱都按到家日。
 */
export const BIRTH_MODES = ["exact", "year_month", "adoption"] as const;
export const birthModeSchema = z.enum(BIRTH_MODES);
export type BirthMode = z.infer<typeof birthModeSchema>;

// 年份与名字长度的上下限放在不依赖 zod 的 pet-limits.ts（输入页的表单校验直接从那里取）；这里重新导出，对外名字不变。
export * from "./pet-limits";

const yearSchema = z.number().int().min(MIN_BIRTH_YEAR).max(MAX_BIRTH_YEAR);
const monthSchema = z.number().int().min(1).max(12);
const daySchema = z.number().int().min(1).max(31);

const ymdShape = { year: yearSchema, month: monthSchema, day: daySchema };

export const birthSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("exact"), ...ymdShape }),
  z.strictObject({
    mode: z.literal("year_month"),
    year: yearSchema,
    month: monthSchema,
    adoption: z.strictObject(ymdShape),
  }),
  z.strictObject({ mode: z.literal("adoption"), ...ymdShape }),
]);
export type Birth = z.infer<typeof birthSchema>;

/** 该年该月的天数（公历）。 */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isValidCalendarDay(year: number, month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

/** 名字按码点计数，1 到 12 个；不得含控制字符。 */
export const nameSchema = z
  .string()
  .transform((s) => s.trim())
  .refine((s) => [...s].length >= 1, "请填写名字")
  .refine((s) => [...s].length <= NAME_MAX_LENGTH, `名字最多 ${NAME_MAX_LENGTH} 个字`)
  .refine((s) => !/\p{C}/u.test(s), "名字里有不能使用的字符");

export const petInputSchema = z
  .strictObject({
    schemaVersion: schemaVersionSchema,
    species: speciesIdSchema,
    name: nameSchema,
    sex: sexSchema,
    birth: birthSchema,
  })
  .superRefine((input, ctx) => {
    const b = input.birth;
    const check = (y: number, m: number, d: number, path: (string | number)[]) => {
      if (!isValidCalendarDay(y, m, d)) {
        ctx.addIssue({ code: "custom", path, message: "日期不存在" });
      }
    };
    if (b.mode === "year_month") {
      check(b.adoption.year, b.adoption.month, b.adoption.day, ["birth", "adoption"]);
    } else if (b.mode === "exact" || b.mode === "adoption") {
      check(b.year, b.month, b.day, ["birth"]);
    }
  });

export type PetInput = z.infer<typeof petInputSchema>;
