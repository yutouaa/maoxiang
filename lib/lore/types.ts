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
  /**
   * 全部条目，含被过滤的（贬义、隐藏）。只给后置校验用：防止模型复述任何一条原文、编造雅号。
   * 不得用于展示或匹配。
   */
  all: readonly LoreEntry[];
}

/** 特征词表里的一个原子取值（species/<id>/features.json）。 */
export interface AtomSpec {
  id: string;
  aliases: string[];
  /** true：可以让视觉模型自动填；false：只能由用户手选或由规则推出。 */
  extract: boolean;
  /** 白话识别提示，不是古籍原文，不进入引文显示。看图模型据此判断，可以写得详细（含「不算」的情形）。 */
  gloss?: string;
  /** 给写作模型看的一句话描述；没有就用 gloss。判断要点留在 gloss 里，免得写作模型把它照抄进正文。 */
  brief?: string;
  /** 界面用的白话叫法（古称才需要）与色样，不进提示词。 */
  plain?: string;
  swatch?: string[];
}

export interface FeatureDef {
  id: string;
  photo_observable: PhotoObservable;
  /** one：同时只有一个取值；many：可同时有多个。 */
  cardinality: "one" | "many";
  atoms: AtomSpec[];
}

export interface FeatureSpec {
  schemaVersion: 1;
  /** 「已观察，但不在列出的取值里」的取值名。 */
  residual: string;
  features: FeatureDef[];
}

/** 古籍写法到原子取值的映射：原子数组 | 部分可验证 | 照片确认不了。 */
export type ValueMapping = string[] | { atoms: string[]; partial: true } | null;

export interface MatchingConfig {
  /** 返回条数上限。 */
  max: number;
  /** 其中弱命中最多几条。 */
  maxWeak: number;
  /** 弱命中至少要满足这个比例的条件。 */
  minWeakRatio: number;
  /** 模型给出的特征低于这个置信度就当作没观察到。用户手选的不受限。 */
  minConfidence: number;
  /** 来源层级的优先顺序，靠前的排在前面。 */
  layerRank: string[];
}

export interface LoreMap {
  schemaVersion: 1;
  unverifiable_features: string[];
  matching: MatchingConfig;
  values: Record<string, Record<string, ValueMapping>>;
  exclude: Record<string, string>;
  overrides: Record<
    string,
    {
      note: string;
      drop?: { feature: string; value: string }[];
      replace?: { feature: string; atoms: string[]; partial?: boolean }[];
    }
  >;
  derive: Record<string, { feature: string; value: string }[]>;
}

/** 一条观察到的特征（对应 FeaturesJSON.features 的一项）。 */
export interface ObservedFeature {
  feature: string;
  value: string;
  confidence?: number;
  source?: "model" | "user";
}

export type LoreStrength = "full" | "partial";

/** 命中的条文，字段与契约草案的 LoreHit 一致。 */
export interface LoreHit {
  entryId: string;
  strength: LoreStrength;
  matched: { feature: string; value: string }[];
  quote: string;
  citation: { book: string; layer: string; marker: string | null };
  polarity: LorePolarity;
}

export type UnmatchedReason = "unobserved" | "unverifiable" | "partial";

/** 命中的详情：契约字段之外，给提示词用的名目与未满足的条件。 */
export interface LoreHitDetail extends LoreHit {
  entryName: string | null;
  /** 古籍写法的条件里没能确认的部分。strength 为 partial 时至少有一项。 */
  unmatched: { feature: string; value: string; reason: UnmatchedReason }[];
}
