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
  it('PNG 魔数、尺寸 1200×630、体积 ≤ 900 KB、无溢出', async () => {
    const r = await renderBrandCard(await realModel())
    expect(r.png.subarray(0, 8).equals(PNG_MAGIC)).toBe(true)
    expect([r.png.readUInt32BE(16), r.png.readUInt32BE(20)]).toEqual([OG_WIDTH, OG_HEIGHT])
    expect([r.width, r.height]).toEqual([1200, 630])
    expect(r.png.length).toBeLessThanOrEqual(900 * 1024) // 底图是画卷的照片，无损压缩下来就是这个量级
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

  /** 画面里颜色接近 (r,g,b) 的像素围出的框，只看给定区域 */
  async function bbox(match: (r: number, g: number, b: number) => boolean, x0: number, y0: number, x1: number, y1: number) {
    const { png } = await renderBrandCard(await realModel())
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const box = { left: Infinity, top: Infinity, right: -1, bottom: -1, count: 0 }
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * info.width + x) * 3
        if (!match(data[i], data[i + 1], data[i + 2])) continue
        box.left = Math.min(box.left, x)
        box.right = Math.max(box.right, x + 1)
        box.top = Math.min(box.top, y)
        box.bottom = Math.max(box.bottom, y + 1)
        box.count++
      }
    }
    return box
  }
  const crimson = (r: number, g: number, b: number) => r > 95 && r < 190 && g < 60 && b < 80

  it('站名在左边的空绢上，不压到右边的花；口号与印在它下面', async () => {
    const title = await bbox(crimson, 40, 60, 780, 380)
    expect(title.count).toBeGreaterThan(10_000)
    expect(title.left).toBeGreaterThan(80)
    expect(title.right).toBeLessThan(620)
    const stamp = await bbox(crimson, 300, 390, 520, 560)
    expect(stamp.count).toBeGreaterThan(1500) // 印是朱砂底，64×64 里大半是红
    expect(stamp.top).toBeGreaterThan(title.bottom)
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

describe('品牌图：调色板与站点主题一致', () => {
  const css = fs.readFileSync(path.join(ROOT, 'app', 'theme.css'), 'utf8')
  const token = (name: string) => new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css)?.[1]

  it('底、字、描线、朱砂与印文都和 app/theme.css 的 @theme 一致', () => {
    expect(BRAND_PALETTE).toEqual({ ink: token('ink'), paper: token('paper'), gilt: token('gilt'), cinnabar: token('cinnabar'), sealInk: token('seal-ink') })
  })

  it('结果卡的深色块、金、朱砂也取自同一套主题：几张图并排出现时不割裂', async () => {
    const { theme } = await loadTheme('cat')
    const deep = css.slice(css.indexOf('.on-deep {'))
    const onDeep = (name: string) => new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`).exec(deep)?.[1]
    expect(theme.palette).toMatchObject({ ink: onDeep('ink'), paper: onDeep('paper'), paperDim: onDeep('paper-dim'), gold: onDeep('gold'), goldDim: token('gilt'), cinnabar: token('cinnabar') })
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
    const json = JSON.stringify(buildBrandTree(await realModel(), ''))
    expect(json).not.toMatch(/[猫狗]/)
    expect(json).not.toMatch(/(?<![A-Za-z])(?:cat|dog)(?![a-z])/i)
  })
})
