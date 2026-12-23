import { z } from "zod";
import type { FeatureVocab } from "./vocab";

/**
 * 词表文件（species/<id>/features.json）的解析：只给服务端页面（app/[species]/r/[id]/page.tsx）用。
 * 单独一个文件，是因为 zod 约 110 KB，浏览器里的组件只需要 ./vocab 的类型与 findAtom，不该为此多下载。
 */

const rawSchema = z.object({
  residual: z.string().min(1).optional(),
  features: z.array(
    z.object({
      id: z.string().min(1),
      photo_observable: z.string().optional(),
      cardinality: z.string().optional(),
      atoms: z.array(z.object({ id: z.string().min(1), gloss: z.string().optional(), plain: z.string().optional(), swatch: z.array(z.string()).optional() }).passthrough()),
    }).passthrough(),
  ),
});

export function parseVocab(raw: unknown): FeatureVocab | null {
  const parsed = rawSchema.safeParse(raw);
  if (!parsed.success) return null;
  return {
    residual: parsed.data.residual ?? "其他",
    features: parsed.data.features.map((f) => ({
      id: f.id,
      observable: f.photo_observable === "是" || f.photo_observable === "部分",
      many: f.cardinality === "many",
      atoms: f.atoms.map((a) => ({ id: a.id, gloss: a.gloss, plain: a.plain, swatch: a.swatch })),
    })),
  };
}
