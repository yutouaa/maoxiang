import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { beforeAll, describe, expect, it } from 'vitest'
import { ensureFonts } from '../../scripts/fonts/ensure.mjs'
import { loadCardFonts } from '../../lib/card/fonts'
import { renderCard, type CardVariant } from '../../lib/card/render'
import { loadTheme, pickCoatGroup } from '../../lib/card/theme'
import { sanitizeName } from '../../lib/card/text'
import { CARD_HEIGHT, CARD_WIDTH, OG_HEIGHT, OG_WIDTH } from '../../lib/card/geometry'
import { BASELINE, LONGEST_QUOTE, MAX_BYTES, sample } from './samples'

const BASELINE_DIR = path.join(__dirname, '__baselines__')
const UPDATE = process.env.UPDATE_CARD_BASELINES === '1'
// 基线按 1/4 缩小后比对：允许跨平台的抗锯齿差异，但版式、配色、文字位置变了就会失败
const THUMB = { width: 270, height: 360 }
const MAX_MEAN_DIFF = 2.5 // 0-255 的平均绝对差

beforeAll(async () => {
  await ensureFonts({ log: () => {} })
}, 240_000)

function pngSize(buf: Buffer) {
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

describe('分享卡渲染', () => {
  for (const variant of ['card', 'og'] as CardVariant[]) {
    for (const [key, model] of Object.entries(BASELINE)) {
      it(`${key} · ${variant}：尺寸正确、体积在上限内、无溢出`, async () => {
        const r = await renderCard(model, variant)
        expect(pngSize(r.png)).toEqual(variant === 'card' ? { width: CARD_WIDTH, height: CARD_HEIGHT } : { width: OG_WIDTH, height: OG_HEIGHT })
        expect(r.png.length).toBeLessThanOrEqual(MAX_BYTES[variant])
        expect(r.overflows, JSON.stringify(r.overflows)).toEqual([])
      })
    }
  }

  it('最长引文（57 字）在主卡上放得下，并且是原文，没有被截断或改写', async () => {
    const r = await renderCard(sample({ quote: { text: LONGEST_QUOTE, cite: '《猫苑》· 引书' } }), 'card')
    expect(r.quoteUsed).toBe('model')
    expect(r.overflows).toEqual([])
  })

  it('最长宠物名（12 字）与最长引文同时出现也不溢出', async () => {
    const r = await renderCard(sample({ name: '十二个字的猫名字也不溢出', quote: { text: LONGEST_QUOTE, cite: '《猫苑》· 引书' } }), 'card')
    expect(r.overflows).toEqual([])
  })

  it('没有引文时用题词，题词不带出处', async () => {
    const r = await renderCard(sample({ quote: null }), 'card')
    expect(r.quoteUsed).toBe('fallback')
    expect(r.overflows).toEqual([])
  })

  it('引文放不下时退回题词，而不是截断原文', async () => {
    const huge = '甲'.repeat(400)
    const r = await renderCard(sample({ quote: { text: huge, cite: null } }), 'card')
    expect(r.quoteUsed).toBe('fallback')
  })

  it('二维码内容变了，图就变（它真的画上去了）', async () => {
    const a = await renderCard(sample({ shareUrl: 'http://localhost:3000/x/r/aaaaaaaa' }), 'card')
    const b = await renderCard(sample({ shareUrl: 'http://localhost:3000/x/r/bbbbbbbb' }), 'card')
    expect(a.png.equals(b.png)).toBe(false)
  })

  it('同样的输入出同样的图（缓存键可以只靠输入）', async () => {
    const a = await renderCard(sample(), 'card')
    const b = await renderCard(sample(), 'card')
    expect(a.png.equals(b.png)).toBe(true)
  })

  it('渲染 p95 小于 1.5 秒（字体已缓存，串行 20 次）', async () => {
    await renderCard(sample(), 'card') // 预热
    const times: number[] = []
    for (let i = 0; i < 20; i++) {
      const t = performance.now()
      await renderCard(sample({ id: `perf${i}`, shareUrl: `http://localhost:3000/cat/r/perf${i}` }), 'card')
      times.push(performance.now() - t)
    }
    times.sort((a, b) => a - b)
    const p95 = times[Math.ceil(times.length * 0.95) - 1]
    expect(p95).toBeLessThan(1500)
  }, 60_000)

  it('狗桩主题也能出图（物种换成桩，不改代码）', async () => {
    const r = await renderCard(sample({ species: 'fixture-dog', coatGroup: 'plain', name: '桩桩' }), 'card')
    expect(r.overflows).toEqual([])
    expect(pngSize(r.png)).toEqual({ width: CARD_WIDTH, height: CARD_HEIGHT })
  })
})

describe('画面基线（缩略图比对）', () => {
  const cases: [string, ReturnType<typeof sample>, CardVariant][] = [
    ['orange-card', BASELINE.orange, 'card'],
    ['black-card', BASELINE.black, 'card'],
    ['white-card', BASELINE.white, 'card'],
    ['calico-og', BASELINE.calico, 'og'],
    ['dog-stub-card', sample({ species: 'fixture-dog', coatGroup: 'plain', name: '桩桩' }), 'card'],
  ]
  for (const [name, model, variant] of cases) {
    it(`${name}`, async () => {
      const r = await renderCard(model, variant)
      const file = path.join(BASELINE_DIR, `${name}.png`)
      const size = variant === 'card' ? THUMB : { width: 300, height: 158 }
      const small = await sharp(r.png).resize(size.width, size.height, { fit: 'fill' }).png({ compressionLevel: 9 }).toBuffer()
      if (UPDATE || !fs.existsSync(file)) {
        fs.mkdirSync(BASELINE_DIR, { recursive: true })
        fs.writeFileSync(file, small)
        return
      }
      const a = await sharp(small).removeAlpha().raw().toBuffer()
      const b = await sharp(fs.readFileSync(file)).removeAlpha().raw().toBuffer()
      expect(a.length).toBe(b.length)
      let sum = 0
      for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i])
      const mean = sum / a.length
      expect(mean, `${name} 与基线的平均差 ${mean.toFixed(2)}；确认是有意改动后运行 UPDATE_CARD_BASELINES=1 npm test 更新基线`).toBeLessThan(MAX_MEAN_DIFF)
    })
  }
})

describe('毛色分组与宠物名过滤', () => {
  it('按毛色取值选剪影分组，先命中先得', async () => {
    const { theme } = await loadTheme('cat')
    // 取值是 T5-2 特征词表里的原子取值
    expect(pickCoatGroup(theme, ['纯黑'])).toBe('black')
    expect(pickCoatGroup(theme, ['纯白'])).toBe('white')
    expect(pickCoatGroup(theme, ['纯黄'])).toBe('orange')
    expect(pickCoatGroup(theme, ['三色'])).toBe('calico')
    expect(pickCoatGroup(theme, ['黑白'])).toBe('blackwhite')
    expect(pickCoatGroup(theme, ['黄白'])).toBe('orangewhite')
    expect(pickCoatGroup(theme, ['纯貍'])).toBe('tabby')
    expect(pickCoatGroup(theme, ['金丝褐'])).toBe('tabby')
    expect(pickCoatGroup(theme, ['纯紫'])).toBe('gray')
    expect(pickCoatGroup(theme, [])).toBe('neutral')
    expect(pickCoatGroup(theme, ['不认识的颜色'])).toBe('neutral')
  })

  it('字体里没有的字符（emoji、生僻字）被去掉；二级字「橘咪」保留；超长截到 12 字；空了用占位名', async () => {
    const { renderable } = await loadCardFonts()
    expect(sanitizeName('橘子🐱', renderable, '无名')).toBe('橘子')
    expect(sanitizeName('橘咪', renderable, '无名')).toBe('橘咪')
    expect(sanitizeName('🐱🐱', renderable, '无名')).toBe('无名')
    expect(sanitizeName('一二三四五六七八九十甲乙丙丁', renderable, '无名')).toBe('一二三四五六七八九十甲乙')
    expect(sanitizeName('  Mimi 　 小狸  ', renderable, '无名')).toBe('Mimi 小狸')
    expect(sanitizeName('a\u0000b​c', renderable, '无名')).toBe('abc')
  })

  it('物种标识里带路径穿越会被拒绝', async () => {
    await expect(loadTheme('../etc')).rejects.toThrow('没有这个物种')
    await expect(loadTheme('a/b')).rejects.toThrow('没有这个物种')
  })
})
