import { z } from "zod";
import {
  branchSchema,
  elementSchema,
  ganzhiSchema,
  isoDateSchema,
  isoDateTimeSchema,
  schemaVersionSchema,
  speciesIdSchema,
  stemSchema,
  tenGodSchema,
} from "./common";
import { birthModeSchema } from "./pet";

export const PILLAR_SOURCES = ["birth", "adoption", "substitute"] as const;
export const CONFIDENCES = ["high", "medium", "low"] as const;

export const pillarSchema = z.strictObject({
  ganzhi: ganzhiSchema,
  stem: stemSchema,
  branch: branchSchema,
  stemElement: elementSchema,
  branchElement: elementSchema,
  /** 对日主的十神；日柱本身为 null。 */
  tenGod: tenGodSchema.nullable(),
  nayin: z.string().min(1),
  /** birth 按生日；adoption 按到家日；substitute 是代用（只知年月时的日柱）。 */
  source: z.enum(PILLAR_SOURCES),
  confidence: z.enum(CONFIDENCES),
  note: z.string().optional(),
});
export type Pillar = z.infer<typeof pillarSchema>;

export const RELATION_TYPES = ["冲", "合", "刑", "害", "破"] as const;
export const relationSchema = z.strictObject({
  type: z.enum(RELATION_TYPES),
  with: z.enum(["year", "month", "day"]),
});

/** 流年或流月的一项。只给「键」（干支、十神、冲合标记），文案由 T5 的短语库按键取。 */
export const flowItemSchema = z.strictObject({
  ganzhi: ganzhiSchema,
  tenGod: tenGodSchema,
  relations: z.array(relationSchema),
  /** 起止日（Asia/Shanghai 日历日，含起止）。 */
  from: isoDateSchema,
  to: isoDateSchema,
});
export type FlowItem = z.infer<typeof flowItemSchema>;

export const SEASON_STATES = ["旺", "相", "休", "囚", "死"] as const;

/**
 * 盘面。无时柱：hour 恒为 null，且不得出现任何时柱衍生字段（测试做深度扫描）。
 * elements 的数值含义（计数或权重）由 T3 在 docs/chart-rules.md 里定义，这里只要求非负。
 */
export const chartSchema = z.strictObject({
  schemaVersion: schemaVersionSchema,
  species: speciesIdSchema,
  engine: z.strictObject({ name: z.string(), version: z.string() }),
  mode: birthModeSchema,
  pillars: z.strictObject({
    year: pillarSchema,
    month: pillarSchema,
    day: pillarSchema,
    hour: z.null(),
  }),
  dayMaster: z.strictObject({
    stem: stemSchema,
    element: elementSchema,
    yinYang: z.enum(["yin", "yang"]),
    seasonState: z.enum(SEASON_STATES),
  }),
  elements: z.strictObject({
    木: z.number().min(0),
    火: z.number().min(0),
    土: z.number().min(0),
    金: z.number().min(0),
    水: z.number().min(0),
  }),
  boundary: z.strictObject({
    /** 出生日（或起盘日）恰逢交节：整天按正午起算，并在此标注。 */
    jieDay: z.boolean(),
    term: z.string().optional(),
    termTime: isoDateTimeSchema.optional(),
    assumption: z.literal("noon"),
  }),
  flow: z.strictObject({
    asOf: isoDateSchema,
    year: flowItemSchema,
    month: flowItemSchema,
  }),
  /** 因无时柱而屏蔽的断语键。 */
  masked: z.array(z.string()),
  warnings: z.array(z.string()),
});
export type ChartJSON = z.infer<typeof chartSchema>;
