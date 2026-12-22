import { z } from "zod";

/**
 * 前端用的特征词表（只取编辑芯片需要的部分）。来源是 species/<id>/features.json（T5 维护），
 * 由服务端页面解析后传给客户端组件；文件缺失或格式不认识时返回 null，编辑功能随之关闭，不影响展示与解读。
 */
export interface FeatureVocab {
  /** 「其他」：已观察、但不在列出取值里 */
  residual: string;
  features: Array<{
    id: string;
    /** 照片可观察（是、部分）的特征才让用户修改 */
    observable: boolean;
    /** many：可多选 */
    many: boolean;
    /** plain 是古称的白话叫法，swatch 是色样（毛色、眼色） */
    atoms: Array<{ id: string; gloss?: string; plain?: string; swatch?: string[] }>;
  }>;
}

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

export type FeatureAtom = FeatureVocab["features"][number]["atoms"][number];

/** 按「特征 + 取值」找词表里的原子；词表没有（读不到、「其他」）就是 undefined */
export function findAtom(vocab: FeatureVocab | null, feature: string, value: string): FeatureAtom | undefined {
  return vocab?.features.find((f) => f.id === feature)?.atoms.find((a) => a.id === value);
}
