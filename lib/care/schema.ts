// care.json 的校验。只在服务端与测试里用（带 zod）。
import { z } from "zod";
import { ELEMENTS, STEMS, TEN_GODS } from "@/lib/contracts";
import { SEASONS, type CareData } from "./types";

const text = z.string().trim().min(1);
const keyed = <K extends string>(keys: readonly K[]) => z.strictObject(Object.fromEntries(keys.map((k) => [k, text])) as Record<K, typeof text>);
const template = (...vars: string[]) => text.refine((s) => vars.every((v) => s.includes(`{${v}}`)), `要带 ${vars.map((v) => `{${v}}`).join("、")}`);

export const careSchema: z.ZodType<CareData> = z
  .object({
    schemaVersion: z.literal(1),
    copy: z.strictObject({
      title: text,
      seal: text.length(1),
      stem: template("stem", "element"),
      month: template("tenGod"),
      season: template("season"),
      note: text,
    }),
    scenes: z.array(text).min(1),
    stems: keyed(STEMS),
    elements: z.strictObject(Object.fromEntries(ELEMENTS.map((e) => [e, z.record(z.string(), text)])) as Record<(typeof ELEMENTS)[number], z.ZodRecord<z.ZodString, typeof text>>),
    tenGods: keyed(TEN_GODS),
    seasons: keyed(SEASONS),
    features: z.array(z.strictObject({ feature: text, value: text, label: text, text })),
  })
  .superRefine((d, ctx) => {
    for (const [element, tips] of Object.entries(d.elements)) {
      if (Object.keys(tips).sort().join() !== [...d.scenes].sort().join()) {
        ctx.addIssue({ code: "custom", path: ["elements", element], message: `场景要与 scenes 一致：${d.scenes.join("、")}` });
      }
    }
  });
