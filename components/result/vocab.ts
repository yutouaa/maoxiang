/**
 * 前端用的特征词表（只取编辑芯片需要的部分）。来源是 species/<id>/features.json（T5 维护），
 * 由服务端页面解析后传给客户端组件（解析在 ./vocab-parse，要用 zod）；文件缺失或格式不认识时为 null，编辑功能随之关闭，不影响展示与解读。
 *
 * 这个文件会被客户端组件按值导入（findAtom），所以不能引 zod，也**不要从这里重新导出 parseVocab**：
 * 那样 zod 又会跟着进结果页的首包（tests/t2/client-bundle.test.ts 守着）。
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

export type FeatureAtom = FeatureVocab["features"][number]["atoms"][number];

/** 按「特征 + 取值」找词表里的原子；词表没有（读不到、「其他」）就是 undefined */
export function findAtom(vocab: FeatureVocab | null, feature: string, value: string): FeatureAtom | undefined {
  return vocab?.features.find((f) => f.id === feature)?.atoms.find((a) => a.id === value);
}
