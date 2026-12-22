import { z } from 'zod'

/** 模板版本：改了版式、字号、配色任何一项都要加一，它是出图缓存键的一部分。 */
export const CARD_TEMPLATE_VERSION = '5'

export type FiveElement = '木' | '火' | '土' | '金' | '水'

/** 渲染分享卡所需的全部数据。由 model.ts 从结果 JSON 映射而来，也可以在测试里直接构造。 */
export interface CardModel {
  species: string
  /** 结果编号。只进二维码与缓存键，不画在卡上。 */
  id: string
  /** 已经过 sanitizeName 过滤的宠物名 */
  name: string
  /** 命格名，如「大林木命」 */
  fateTitle: string
  pillars: {
    key: 'year' | 'month' | 'day'
    label: string
    ganzhi: string
    stemElement: FiveElement
    branchElement: FiveElement
  }[]
  /** 古籍雅号（如「乌云盖雪」），毛色与花纹条件全部对上时才有；没有就是 null，卡上不画 */
  title: string | null
  /** 卡上的一句引文与出处。引文原样来自古籍数据，不得改写、不得截断。 */
  quote: { text: string; cite: string | null } | null
  /** 剪影毛色分组键，必须是 card.json 里 silhouette.groups 的键 */
  coatGroup: string
  /** 二维码内容：分享页地址，不含生日 */
  shareUrl: string
}

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, '颜色必须是 #rrggbb')

const SilhouetteGroup = z.object({
  /** 命中这些关键字之一就归入此组；按 groups 声明顺序依次匹配，先中先得 */
  match: z.array(z.string().min(1)),
  fill: color,
  accent: color,
  pattern: z.enum(['none', 'stripes', 'patches']).default('none'),
  patch1: color.optional(),
  patch2: color.optional(),
})

export const CardThemeSchema = z.object({
  schemaVersion: z.literal(1),
  brand: z.object({ name: z.string().min(1), tagline: z.string().min(1) }),
  labels: z.object({
    year: z.string(),
    month: z.string(),
    day: z.string(),
    disclaimer: z.string(),
    scan: z.string(),
    fallbackName: z.string().min(1),
    fateSuffix: z.string(),
  }),
  /** 没有可用古籍引文时的题词。它是通行俗语，不冒充古籍，所以不带出处。 */
  fallbackQuote: z.object({ text: z.string().min(1) }),
  palette: z.object({
    ink: color,
    ink2: color,
    paper: color,
    paperDim: color,
    gold: color,
    goldDim: color,
    cinnabar: color,
    elements: z.object({ 木: color, 火: color, 土: color, 金: color, 水: color }),
  }),
  /**
   * 雅号表：按顺序优先（越具体越靠前）。entry 是古籍条目编号，只有解读依据里这一条「全部条件满足」时才上卡，
   * 名字照抄条目的 entry_name（测试守着，不自造）。
   */
  titles: z
    .object({ label: z.string().min(1), entries: z.array(z.object({ entry: z.string().min(1), title: z.string().min(1).max(6) })) })
    .optional(),
  /** 毛色特征名，从 FeaturesJSON 里取这一项的取值来选剪影分组 */
  coatFeature: z.string().min(1),
  silhouette: z.object({
    /** 相对 species/<id>/ 的 SVG 文件，里面有 {{fill}} 等占位符 */
    asset: z.string().min(1),
    defaultGroup: z.string().min(1),
    groups: z.record(z.string(), SilhouetteGroup),
  }),
})

export type CardTheme = z.infer<typeof CardThemeSchema>
export type SilhouetteGroup = z.infer<typeof SilhouetteGroup>
