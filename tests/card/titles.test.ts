// 分享卡上的雅号（古籍名号）：只有全部条件对上的条目才上卡，名字照抄古籍条目，不自造。
import { beforeAll, describe, expect, it } from 'vitest'
import { catFixtures } from '@/fixtures'
import type { LoreResult } from '@/lib/contracts'
import { loadLoreMatcher } from '../../lib/lore'
import { ensureFonts } from '../../scripts/fonts/ensure.mjs'
import { loadCardFonts } from '../../lib/card/fonts'
import { buildCardModel, pickTitle } from '../../lib/card/model'
import { renderCard } from '../../lib/card/render'
import { loadTheme } from '../../lib/card/theme'

beforeAll(async () => {
  await ensureFonts({ log: () => {} })
}, 240_000)

const exact = catFixtures.exact.record
const hit = (entryId: string, strength: 'full' | 'partial' = 'full'): LoreResult['hits'][number] => ({
  entryId,
  strength,
  matched: [],
  quote: '纯白而尾独黑者，名雪里拖枪，最吉',
  citation: { book: '猫苑', layer: '相猫经原文', marker: null },
  polarity: '褒',
})
const lore = (...hits: LoreResult['hits']): LoreResult => ({ schemaVersion: 1, species: 'cat', hits })

describe('雅号表（species/cat/card.json）', () => {
  it('每一条都是可展示、能匹配的古籍条目，名号照抄条目里的名字，字体画得出来', async () => {
    const { theme } = await loadTheme('cat')
    const { renderable } = await loadCardFonts()
    const byId = new Map(loadLoreMatcher('cat').model.entries.map((e) => [e.entry.id, e.entry]))
    expect(theme.titles!.entries.length).toBeGreaterThan(0)
    for (const { entry, title } of theme.titles!.entries) {
      const found = byId.get(entry)
      expect(found, `${entry} 不在可匹配的条目里（被隐藏、贬义或排除）`).toBeDefined()
      // 条目名可能是「金被银床、金簪插银瓶」这样的并列写法，卡上取其中一个
      expect((found!.entry_name ?? '').split('、'), `${entry} 的名号`).toContain(title)
      for (const ch of title) expect(renderable.has(ch), `${title} 缺字 ${ch}`).toBe(true)
    }
  })

  it('白猫黑尾这类真实特征能走到雅号（与匹配器一起验，不是只验表）', async () => {
    const { theme } = await loadTheme('cat')
    const match = (o: Record<string, string>) => {
      const hits = loadLoreMatcher('cat').match(Object.entries(o).map(([feature, value]) => ({ feature, value, confidence: 1 })))
      return pickTitle(lore(...hits.map((h) => ({ ...hit(h.entryId, h.strength), quote: h.quote }))), theme)?.title ?? null
    }
    expect(match({ 毛色: '纯白', 尾色: '黑' })).toBe('雪里拖枪')
    expect(match({ 毛色: '纯黑' })).toBe('铁色')
    expect(match({ 毛色: '黑白', 背色: '黑', 肚腿蹄爪色: '白' })).toBe('乌云盖雪')
    expect(match({ 毛色: '黄白' })).toBeNull()
  })
})

describe('雅号怎么上卡', () => {
  it('部分命中不算；表里靠前的优先', async () => {
    const { theme } = await loadTheme('cat')
    expect(pickTitle(lore(hit('maoyuan-maose-061', 'partial')), theme)).toBeNull()
    expect(pickTitle(lore(hit('maoyuan-maose-052'), hit('maoyuan-maose-061')), theme)?.title).toBe('雪里拖枪')
    expect(pickTitle(null, theme)).toBeNull()
  })

  it('有雅号时卡上的引文就是这一条的原文与出处；没有就照旧取解读里的引文', async () => {
    const { theme } = await loadTheme('cat')
    const { renderable } = await loadCardFonts()
    const build = (l: LoreResult | null) => buildCardModel({ record: { ...exact, lore: l }, shareUrl: 'http://h/x', theme, renderable })
    const named = build(lore(hit('maoyuan-maose-061')))
    expect(named.title).toBe('雪里拖枪')
    expect(named.quote).toEqual({ text: '纯白而尾独黑者，名雪里拖枪，最吉', cite: '《猫苑》· 相猫经原文' })
    const plain = build(null)
    expect(plain.title).toBeNull()
    expect(plain.quote?.text).toBe('纯白而尾独黑者，名雪里拖枪，最吉') // 来自解读的引文表
  })

  it('最长的雅号与最长的引文同时出现，主卡和链接预览图都不溢出', async () => {
    const { theme } = await loadTheme('cat')
    const { renderable } = await loadCardFonts()
    const longest = [...theme.titles!.entries].sort((a, b) => [...b.title].length - [...a.title].length)[0]
    const model = buildCardModel({ record: { ...exact, lore: lore(hit(longest.entry)) }, shareUrl: 'http://h/x', theme, renderable })
    for (const variant of ['card', 'og'] as const) {
      const r = await renderCard(model, variant)
      expect(r.overflows, JSON.stringify(r.overflows)).toEqual([])
    }
  })
})
