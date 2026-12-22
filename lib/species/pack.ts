import { z } from "zod";
import { schemaVersionSchema, speciesIdSchema } from "@/lib/contracts";

/** species/<id>/pack.json 的内容（T1 维护）。其余文件由各线程按 docs/architecture.md 的归属维护。 */
export const lifeStageSchema = z.strictObject({
  key: z.string().min(1),
  label: z.string().min(1),
  /** 该阶段从多少个月龄起；第一项必须是 0，之后严格递增。 */
  fromMonths: z.number().int().min(0),
});

export const packFileSchema = z
  .strictObject({
    schemaVersion: schemaVersionSchema,
    id: speciesIdSchema,
    /** false 时注册表不对外暴露（路由 404）。 */
    enabled: z.boolean(),
    /** 物种名，如「猫」；只用于界面文案，业务代码不得写死。 */
    name: z.string().min(1),
    /** 称谓，如「猫咪」。 */
    petTerm: z.string().min(1),
    lifespan: z.strictObject({
      minYears: z.number().positive(),
      maxYears: z.number().positive(),
    }),
    lifeStages: z.array(lifeStageSchema).min(1),
  })
  .superRefine((p, ctx) => {
    if (p.lifespan.minYears > p.lifespan.maxYears) {
      ctx.addIssue({ code: "custom", path: ["lifespan"], message: "寿命区间下限不能大于上限" });
    }
    p.lifeStages.forEach((s, i) => {
      if (i === 0 && s.fromMonths !== 0) ctx.addIssue({ code: "custom", path: ["lifeStages", 0], message: "第一个年龄阶段必须从 0 月龄起" });
      if (i > 0 && s.fromMonths <= p.lifeStages[i - 1].fromMonths) {
        ctx.addIssue({ code: "custom", path: ["lifeStages", i], message: "年龄阶段必须按月龄严格递增" });
      }
    });
  });
export type PackFile = z.infer<typeof packFileSchema>;

/** 物种包里各线程负责的部分；pack.parts 标出磁盘上实际存在的，缺失的部分业务代码要能降级。 */
export const PACK_PARTS = {
  copy: "copy.json",
  features: "features.json",
  lore: "lore",
  rules: "rules",
  vision: "vision.json",
  prompts: "prompts",
  card: "card.json",
  assets: "assets",
  portraits: "portraits.json",
} as const;
export type PackPartName = keyof typeof PACK_PARTS;

export interface SpeciesPack extends PackFile {
  /** 物种目录的绝对路径。 */
  readonly dir: string;
  /** 各部分是否存在于磁盘。古籍等可以暂时为空，解读自动退化成只有推演。 */
  readonly parts: Readonly<Record<PackPartName, boolean>>;
  /** 物种目录内的绝对路径；拒绝跳出目录的相对路径。 */
  resolve(...segments: string[]): string;
  /** 读取并缓存物种目录内的 JSON 文件；不存在时抛错。传 schema 则同时校验。 */
  readJson<T = unknown>(relPath: string, schema?: z.ZodType<T>): T;
  /** 按月龄取年龄阶段。 */
  lifeStageForMonths(ageMonths: number): PackFile["lifeStages"][number];
}
