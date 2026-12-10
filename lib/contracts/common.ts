import { z } from "zod";

/** 契约版本。所有顶层 JSON 契约都带 schemaVersion；破坏性变更才升版本，加可选字段不升。 */
export const SCHEMA_VERSION = 1 as const;
export const schemaVersionSchema = z.literal(SCHEMA_VERSION);

/** 物种标识：小写字母开头的短横线 slug。真实存在的物种以 species/<id>/pack.json 为准（见 lib/species）。 */
export const speciesIdSchema = z.string().regex(/^[a-z][a-z0-9-]{1,23}$/, "物种标识不合法");

export const ELEMENTS = ["木", "火", "土", "金", "水"] as const;
export const elementSchema = z.enum(ELEMENTS);
export type Element = z.infer<typeof elementSchema>;

/** 十神（对日主）。tyme4ts 的「七杀」按此名输出；T3 若遇到别名需归一到本表。 */
export const TEN_GODS = ["比肩", "劫财", "食神", "伤官", "偏财", "正财", "七杀", "正官", "偏印", "正印"] as const;
export const tenGodSchema = z.enum(TEN_GODS);
export type TenGod = z.infer<typeof tenGodSchema>;

export const STEMS = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"] as const;
export const BRANCHES = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"] as const;
export const stemSchema = z.enum(STEMS);
export const branchSchema = z.enum(BRANCHES);
/** 干支，如「甲辰」。 */
export const ganzhiSchema = z.string().regex(/^[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]$/, "干支格式不对");

/** 日期 YYYY-MM-DD（Asia/Shanghai 的日历日）。 */
export const isoDateSchema = z.iso.date();
/** 带时区偏移的时刻，如 2024-02-04T16:27:00+08:00。 */
export const isoDateTimeSchema = z.iso.datetime({ offset: true });

/** 模型信息：规则版或 mock 时 provider 为 rules 或 mock。 */
export const modelInfoSchema = z.strictObject({
  provider: z.string(),
  name: z.string(),
  promptVersion: z.string(),
});
export type ModelInfo = z.infer<typeof modelInfoSchema>;

/** 注入式时钟：业务代码不直接 new Date()，方便测试与时区无关。 */
export interface Clock {
  now(): Date;
}
export const systemClock: Clock = { now: () => new Date() };
export function fixedClock(iso: string): Clock {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) throw new Error(`fixedClock：时间不合法 ${iso}`);
  return { now: () => new Date(t.getTime()) };
}
