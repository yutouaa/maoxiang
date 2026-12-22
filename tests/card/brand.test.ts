import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { beforeAll, describe, expect, it } from 'vitest'
import { SITE_NAME, SITE_SLOGAN } from '@/components/site'
import { ensureFonts } from '../../scripts/fonts/ensure.mjs'
import { scanSource } from '../../scripts/lib/species-literals.mjs'
import { BRAND_PALETTE, brandFingerprint, buildBrandModel, buildBrandTree, renderBrandCard } from '../../lib/card/brand'
import { loadCardFonts } from '../../lib/card/fonts'
import { OG_HEIGHT, OG_WIDTH } from '../../lib/card/geometry'
import { loadTheme } from '../../lib/card/theme'

const ROOT = process.cwd()
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

beforeAll(async () => {
  await ensureFonts({ log: () => {} })
}, 240_000)

async function realModel() {
  const { renderable } = await loadCardFonts()
  return buildBrandModel(renderable)
}

describe('品牌图：渲染', () => {
  it('PNG 魔数、尺寸 1200×630、体积 ≤ 600 KB、无溢出', async () => {
    const r = await renderBrandCard(await realModel())
    expect(r.png.subarray(0, 8).equals(PNG_MAGIC)).toBe(true)
    expect([r.png.readUInt32BE(16), r.png.readUInt32BE(20)]).toEqual([OG_WIDTH, OG_HEIGHT])
    expect([r.width, r.height]).toEqual([1200, 630])
    expect(r.png.length).toBeLessThanOrEqual(600 * 1024)
    expect(r.overflows, JSON.stringify(r.overflows)).toEqual([])
  })

  it('同样的输入出同样的图（ETag 可以只靠输入）', async () => {
    const model = await realModel()
    const a = await renderBrandCard(model)
    const b = await renderBrandCard(model)
    expect(a.png.equals(b.png)).toBe(true)
  })

  it('不读任何物种的数据：物种目录不存在也能出图', async () => {
    const before = process.env.SPECIES_DIR
    process.env.SPECIES_DIR = path.join(ROOT, 'no-such-species-dir')
    try {
      const r = await renderBrandCard(await realModel())
      expect(r.overflows).toEqual([])
    } finally {
      if (before === undefined) delete process.env.SPECIES_DIR
      else process.env.SPECIES_DIR = before
    }
  })

  it('站名与口号在画面正中：字形的左右边距相差不超过 8px，主体上下基本居中', async () => {
    const { png } = await renderBrandCard(await realModel())
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const bright = (r: number, g: number, b: number) => r + g + b > 160
    const bbox = (y0: number, y1: number, x0: number, x1: number) => {
      let minX = Infinity
      let maxX = -1
      let minY = Infinity
      let maxY = -1
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * info.width + x) * 3
          if (!bright(data[i], data[i + 1], data[i + 2])) continue
          minX = Math.min(minX, x)
          maxX = Math.max(maxX, x)
          minY = Math.min(minY, y)
          maxY = Math.max(maxY, y)
        }
      }
      return { left: minX, right: maxX + 1, top: minY, bottom: maxY + 1 }
    }
    // 只看中间一列的区域（避开画框与右下角的印）
    const title = bbox(100, 400, 100, 1100)
    const slogan = bbox(430, 500, 100, 1000)
    expect(Math.abs((title.left + title.right) / 2 - OG_WIDTH / 2)).toBeLessThanOrEqual(8)
    expect(Math.abs((slogan.left + slogan.right) / 2 - OG_WIDTH / 2)).toBeLessThanOrEqual(8)
    // 标题没有被画框或安全线吃掉，口号在标题下面
    expect(title.left).toBeGreaterThan(100)
    expect(slogan.top).toBeGreaterThan(title.bottom)
    expect(Math.abs((title.top + slogan.bottom) / 2 - OG_HEIGHT / 2)).toBeLessThanOrEqual(24)
  })

  it('右下角有一枚朱砂印；左上角没有任何文字或印', async () => {
    const { png } = await renderBrandCard(await realModel())
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const count = (x0: number, y0: number, x1: number, y1: number, pred: (r: number, g: number, b: number) => boolean) => {
      let n = 0
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (pred(data[(y * info.width + x) * 3], data[(y * info.width + x) * 3 + 1], data[(y * info.width + x) * 3 + 2])) n++
      return n
    }
    const cinnabar = (r: number, g: number, b: number) => r > 150 && g < 100 && b < 80
    expect(count(960, 440, 1170, 600, cinnabar)).toBeGreaterThan(1500) // 印是朱砂底，76×76 里大半是红
    expect(count(40, 40, 340, 200, (r, g, b) => r + g + b > 160)).toBe(0) // 左上角只有墨底（大字「毛」从约 365 起）
    expect(count(40, 40, 1160, 600, cinnabar) - count(960, 440, 1170, 600, cinnabar)).toBe(0) // 除印之外没有别的朱砂
  })
})

describe('品牌图：文字来源与缺字降级', () => {
  const all = (...parts: string[]) => new Set(parts.join(''))

  it('站名、口号取自站点常量；印章取站名末字', async () => {
    const m = await realModel()
    expect(m.name).toBe(SITE_NAME)
    expect(m.clauses).toEqual(SITE_SLOGAN.split(' · '))
    expect(m.seal).toBe([...SITE_NAME].at(-1))
  })

  it('字体能渲染站点常量里的每个字（子集不能缺字，否则会画成豆腐块）', async () => {
    const { renderable } = await loadCardFonts()
    const missing = [...SITE_NAME + SITE_SLOGAN.replaceAll(' · ', '')].filter((ch) => !renderable.has(ch))
    expect(missing).toEqual([])
  })

  it('口号某一句含缺字：整句去掉；站名缺字：去掉那个字；印章缺字：不画印', () => {
    const renderable = all('毛相', '以古籍为据')
    const m = buildBrandModel(renderable, { name: '毛相', slogan: '以古籍为据 · 观相知命' })
    expect(m.clauses).toEqual(['以古籍为据'])
    expect(buildBrandModel(all('毛'), { name: '毛相', slogan: '' })).toEqual({ name: '毛', clauses: [], seal: null })
  })

  it('站名一个字都留不下：抛错，不出一张没有品牌名的图', () => {
    expect(() => buildBrandModel(all('以古籍为据'), { name: '毛相', slogan: '以古籍为据' })).toThrow()
  })

  it('降级后的模型（没有口号、没有印）也能出图，且无溢出', async () => {
    const { renderable } = await loadCardFonts()
    const m = buildBrandModel(new Set([...renderable].filter((ch) => ch !== '相' && !'以古籍为据观知命'.includes(ch))), { name: SITE_NAME, slogan: SITE_SLOGAN })
    expect(m).toEqual({ name: '毛', clauses: [], seal: null })
    const r = await renderBrandCard(m)
    expect(r.overflows).toEqual([])
    expect([r.png.readUInt32BE(16), r.png.readUInt32BE(20)]).toEqual([OG_WIDTH, OG_HEIGHT])
  })

  it('指纹：文字、调色板、版本任何一项变了都不同', async () => {
    const m = await realModel()
    const base = brandFingerprint(m)
    expect(base).toMatch(/^[0-9a-f]{32}$/)
    expect(brandFingerprint({ ...m, name: `${m.name}相` })).not.toBe(base)
    expect(brandFingerprint({ ...m, seal: null })).not.toBe(base)
    expect(brandFingerprint({ ...m })).toBe(base)
  })
})

describe('品牌图：调色板与站点主题、物种卡一致', () => {
  const css = fs.readFileSync(path.join(ROOT, 'app', 'globals.css'), 'utf8')
  const token = (name: string) => new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css)?.[1]

  it('ink、ink2、paper、paperDim、gold、cinnabar 与 app/globals.css 的 @theme 一致', () => {
    expect(BRAND_PALETTE.ink).toBe(token('ink'))
    expect(BRAND_PALETTE.ink2).toBe(token('ink-2'))
    expect(BRAND_PALETTE.paper).toBe(token('paper'))
    expect(BRAND_PALETTE.paperDim).toBe(token('paper-dim'))
    expect(BRAND_PALETTE.gold).toBe(token('gold'))
    expect(BRAND_PALETTE.cinnabar).toBe(token('cinnabar'))
  })

  it('与已登记物种的结果卡同一套墨、金、朱砂（品牌图与结果卡并排出现时不会割裂）', async () => {
    const { theme } = await loadTheme('cat')
    for (const k of Object.keys(BRAND_PALETTE) as (keyof typeof BRAND_PALETTE)[]) expect(BRAND_PALETTE[k]).toBe(theme.palette[k])
  })
})

describe('品牌图：不含物种字面量', () => {
  const FILES = ['lib/card/brand.ts', 'lib/card/brand-handler.ts', 'lib/card/brand-meta.ts', 'app/api/brand/og.png/route.ts', 'app/robots.ts']

  it('新增源文件通过物种字面量扫描（猫、狗、cat、dog 都没有）', () => {
    for (const f of FILES) {
      const hits = scanSource(fs.readFileSync(path.join(ROOT, f), 'utf8'), f).map((h: { text: string }) => h.text)
      expect(hits, f).toEqual([])
    }
  })

  it('画面树里的每一段文字、每个样式值都没有物种字面量', async () => {
    const json = JSON.stringify(buildBrandTree(await realModel()))
    expect(json).not.toMatch(/[猫狗]/)
    expect(json).not.toMatch(/(?<![A-Za-z])(?:cat|dog)(?![a-z])/i)
  })
})
