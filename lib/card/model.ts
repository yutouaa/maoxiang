// 从结果记录（排盘、特征、解读）映射成 CardModel。输入类型直接用契约（lib/contracts）。
import type { LoreResult, ReadingJSON, ReadingRecord } from '@/lib/contracts'
import { pickCoatGroup } from './theme'
import { fateTitle as joinFate, sanitizeName } from './text'
import type { CardModel, CardTheme } from './types'

/** 卡片上引文的长度范围：太短没内容，太长挤版面（古籍可展示条目最长 57 字，主卡放得下） */
export const QUOTE_MIN = 4
export const QUOTE_MAX = 60

/** 优先从「相」一节取古籍引文，其次概述、流年、流月；没有就取引文表里第一条。 */
const SECTION_PRIORITY = ['face', 'overview', 'year', 'month']

export function pickQuote(reading: Pick<ReadingJSON, 'sections' | 'citations'> | null | undefined): CardModel['quote'] {
  if (!reading || reading.citations.length === 0) return null
  const byId = new Map(reading.citations.map((c) => [c.id, c]))
  const usable = (id: string) => {
    const c = byId.get(id)
    const n = c ? [...c.quote].length : 0
    return c && n >= QUOTE_MIN && n <= QUOTE_MAX ? c : null
  }
  const sections = [...reading.sections].sort((a, b) => rank(a.key) - rank(b.key))
  for (const s of sections) {
    for (const b of s.blocks) {
      if (b.basis !== 'classic') continue
      for (const id of b.citeIds) {
        const c = usable(id)
        if (c) return toQuote(c)
      }
    }
  }
  for (const c of reading.citations) if (usable(c.id)) return toQuote(c)
  return null
}

/**
 * 雅号：古籍依据里「全部条件满足」的命中，按 card.json 的雅号表顺序取第一个。
 * 部分命中不算（照片看不全的不往猫身上安名号）。返回的命中带逐字引文，卡上的引文优先用它，名号与引文对得上。
 */
export function pickTitle(lore: LoreResult | null | undefined, theme: CardTheme): { title: string; hit: LoreResult['hits'][number] } | null {
  if (!lore || !theme.titles) return null
  const full = new Map(lore.hits.filter((h) => h.strength === 'full').map((h) => [h.entryId, h]))
  for (const { entry, title } of theme.titles.entries) {
    const hit = full.get(entry)
    if (hit) return { title, hit }
  }
  return null
}

function rank(key: string) {
  const i = SECTION_PRIORITY.indexOf(key)
  return i < 0 ? SECTION_PRIORITY.length : i
}

function toQuote(c: { quote: string; book: string; layer: string }): NonNullable<CardModel['quote']> {
  // 出处：《书名》· 来源层级。层级是诚实标注（引书、原书正文、友人转述……），不省略。
  return { text: c.quote, cite: c.layer ? `《${c.book}》· ${c.layer}` : `《${c.book}》` }
}

export interface BuildModelInput {
  /** 结果记录。只用到名字、盘面、特征、古籍依据、解读，不含生日，也没有照片。 */
  record: Pick<ReadingRecord, 'species' | 'id' | 'input' | 'chart' | 'features' | 'lore' | 'reading'>
  shareUrl: string
  theme: CardTheme
  /** 字体能渲染的字符集，见 loadCardFonts().renderable */
  renderable: ReadonlySet<string>
}

export function buildCardModel({ record, shareUrl, theme, renderable }: BuildModelInput): CardModel {
  const coatValues = (record.features?.features ?? []).filter((f) => f.feature === theme.coatFeature).map((f) => f.value)
  const p = record.chart.pillars
  const pillar = (key: 'year' | 'month' | 'day') => ({
    key,
    label: theme.labels[key],
    ganzhi: p[key].ganzhi,
    stemElement: p[key].stemElement,
    branchElement: p[key].branchElement,
  })
  const nickname = pickTitle(record.lore, theme)
  const hitQuote = nickname ? [...nickname.hit.quote].length : 0
  return {
    species: record.species,
    id: record.id,
    name: sanitizeName(record.input.name, renderable, theme.labels.fallbackName),
    fateTitle: joinFate(p.day.nayin, theme.labels.fateSuffix),
    pillars: [pillar('year'), pillar('month'), pillar('day')],
    title: nickname?.title ?? null,
    quote:
      nickname && hitQuote >= QUOTE_MIN && hitQuote <= QUOTE_MAX
        ? toQuote({ quote: nickname.hit.quote, ...nickname.hit.citation })
        : pickQuote(record.reading),
    coatGroup: pickCoatGroup(theme, coatValues),
    shareUrl,
  }
}
