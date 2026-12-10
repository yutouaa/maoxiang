// 古籍条目的类型。
//
// 说明：契约（lib/contracts）由 T1 维护。这里的 LoreEntry 与契约草案（附录 A）逐字段对应，
// 契约冻结后改为从 lib/contracts 重新导出，字段不变。
// 来源层级、门类等枚举值由 schema.json 校验，类型里只写 string，避免在 lib/ 写死物种字面量。

export type LorePolarity = "褒" | "贬" | "中性" | "无法判定";

export type PhotoObservable = "是" | "部分" | "否";

export interface LoreCondition {
  feature: string;
  value: string;
  photo_observable?: PhotoObservable;
}

/** 一条古籍条目。字段名与数据文件一致（schema.json），加载时补 species。 */
export interface LoreEntry {
  species: string;
  id: string;
  book: string;
  juan: string;
  men: string;
  scope: string;
  para_id: number;
  char_start: number;
  char_end: number;
  entry_name?: string | null;
  /** 逐字原文。站内引文只显示这个字段，任何代码都不得改写它。 */
  quote: string;
  judgment_quote?: string | null;
  source_layer: string;
  source_marker?: string | null;
  attributed_to?: string | null;
  cited_book?: string | null;
  conditions: LoreCondition[];
  polarity: LorePolarity;
  related_ids?: string[];
  kanxiang_paraphrase?: Record<string, unknown> | null;
  flags: string[];
  site_hidden?: boolean;
}

/** 数据文件里的条目（未补 species）。 */
export type RawLoreEntry = Omit<LoreEntry, "species">;

/** 条目被挡在展示集之外的原因。一条可以同时有多个原因。 */
export type FilterReason = "site_hidden" | "polarity_negative" | "polarity_undecided";

export interface LoreConfig {
  /** polarity 为「无法判定」的条目是否展示，默认 false（环境变量 LORE_SHOW_UNDECIDED）。 */
  showUndecided: boolean;
}

/** 特征词表文件（04-特征词表.json）的一项，只用于一致性检查。 */
export interface LoreVocabFeature {
  values: string[];
  photo_observable: PhotoObservable;
  first?: string;
}

export type LoreVocab = Record<string, LoreVocabFeature>;

export interface LoreIndex {
  species: string;
  /** 可展示集，按文件名、再按文件内顺序排列。被过滤的条目不在其中。 */
  entries: readonly LoreEntry[];
  byId: ReadonlyMap<string, LoreEntry>;
  /** 键见 featureValueKey。只含可展示条目，值是原始词表写法（复合取值未拆分）。 */
  byFeatureValue: ReadonlyMap<string, readonly LoreEntry[]>;
  byFeature: ReadonlyMap<string, readonly LoreEntry[]>;
  /** 条目里出现的书名，按首次出现排序。 */
  books: readonly string[];
}

export interface LoreReport {
  species: string;
  config: LoreConfig;
  files: { name: string; entries: number }[];
  total: number;
  displayable: number;
  filtered: {
    total: number;
    /** 每个原因各自的条数（同一条有多个原因会重复计入）。 */
    byReason: Record<FilterReason, number>;
    /** 同时命中多个原因的条数。 */
    multiReason: number;
  };
  byBook: Record<string, { total: number; displayable: number }>;
  /** 来源层级分布，分全部与可展示两栏。 */
  bySourceLayer: Record<string, { total: number; displayable: number }>;
  byPolarity: Record<string, { total: number; displayable: number }>;
}

export interface LoreLoadResult {
  index: LoreIndex;
  report: LoreReport;
}
