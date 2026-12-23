// 服务端 PNG 编码（lib/card/png.ts）：无损、不透明、不走调色板。
// 做法：包一层 renderAsync，把每次光栅化出来的 RenderedImage 留下来，同一份像素分别走 resvg 的 asPng() 与 encodePng()，解码后逐字节比。
import { beforeAll, describe, expect, it, vi } from 'vitest'
import sharp from 'sharp'
import { createChartEngine } from '../../lib/chart'
import { ensureFonts } from '../../scripts/fonts/ensure.mjs'
import { loadCardFonts } from '../../lib/card/fonts'
import { buildHepanModel } from '../../lib/hepan/handler'
import { loadHepan } from '../../lib/hepan/load'
import type { HepanPet } from '../../lib/hepan/types'
import { loadQuiz } from '../../lib/quiz/load'

type Rendered = Awaited<ReturnType<typeof import('@resvg/resvg-js').renderAsync>>
const seen: Rendered[] = []

vi.mock('@resvg/resvg-js', async (importOriginal) => {
  const real = await importOriginal<typeof import('@resvg/resvg-js')>()
  return {
    ...real,
    renderAsync: async (...args: Parameters<typeof real.renderAsync>) => {
      const img = await real.renderAsync(...args)
      seen.push(img)
      return img
    },
  }
})

import { encodePng } from '../../lib/card/png'
import { renderBrandCard, buildBrandModel } from '../../lib/card/brand'
import { renderCertificate, type CertificateModel } from '../../lib/card/cert'
import { renderHepan } from '../../lib/card/hepan'
import { renderCard } from '../../lib/card/render'
import { BASELINE } from './samples'

beforeAll(async () => {
  await ensureFonts({ log: () => {} })
}, 240_000)

const decode = (png: Buffer) => sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
const ihdr = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20), bitDepth: png[24], colorType: png[25] })

describe('encodePng', () => {
  it('无损：颜色很多的图（调色板装不下）解码后与原像素逐字节相同', async () => {
    const [w, h] = [96, 64]
    const pixels = Buffer.alloc(w * h * 4)
    let seed = 12345
    for (let i = 0; i < pixels.length; i += 4) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      pixels[i] = seed & 255
      pixels[i + 1] = (seed >> 8) & 255
      pixels[i + 2] = (seed >> 16) & 255
      pixels[i + 3] = 255
    }
    const png = await encodePng({ width: w, height: h, pixels })
    const back = await decode(png)
    expect(back.info).toMatchObject({ width: w, height: h })
    expect(back.data.equals(pixels)).toBe(true)
  })

  it('输出是 8 位 RGB 的真彩 PNG：没有 alpha 通道，也不是调色板', async () => {
    const pixels = Buffer.alloc(8 * 8 * 4, 255)
    const png = await encodePng({ width: 8, height: 8, pixels })
    expect(ihdr(png)).toEqual({ width: 8, height: 8, bitDepth: 8, colorType: 2 })
  })

  it('同样的像素编码出同样的字节', async () => {
    const pixels = Buffer.alloc(64 * 64 * 4)
    for (let i = 0; i < pixels.length; i += 4) pixels.set([i % 251, (i >> 3) % 241, (i >> 5) % 239, 255], i)
    const a = await encodePng({ width: 64, height: 64, pixels })
    const b = await encodePng({ width: 64, height: 64, pixels })
    expect(a.equals(b)).toBe(true)
  })
})

describe('每种服务端出图：像素不透明，encodePng 与 asPng 解码后逐字节相同', () => {
  async function check(label: string, produce: () => Promise<Buffer>) {
    seen.length = 0
    const out = await produce()
    expect(seen.length, `${label}：应当光栅化一次`).toBe(1)
    const img = seen[0]
    const pixels = img.pixels // getter：每次读都复制一份，只读一次
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] !== 255) throw new Error(`${label}：第 ${(i - 3) / 4} 个像素不透明度是 ${pixels[i]}，removeAlpha 会改变画面`)
    }
    const viaResvg = await decode(img.asPng())
    const viaSharp = await decode(await encodePng({ width: img.width, height: img.height, pixels }))
    expect(viaSharp.info.width).toBe(viaResvg.info.width)
    expect(viaSharp.data.equals(viaResvg.data), `${label}：解码像素与 resvg 的 asPng() 不一致`).toBe(true)
    // 接口真正返回的图也是同一份像素
    expect((await decode(out)).data.equals(viaResvg.data), `${label}：路由返回的图与光栅化结果不一致`).toBe(true)
  }

  it('分享卡与 og 图', async () => {
    await check('card', async () => (await renderCard(BASELINE.orange, 'card')).png)
    await check('og', async () => (await renderCard(BASELINE.calico, 'og')).png)
  })

  it('品牌图', async () => {
    const { renderable } = await loadCardFonts()
    await check('brand', async () => (await renderBrandCard(buildBrandModel(renderable))).png)
  })

  it('认定书', async () => {
    const quiz = loadQuiz('cat')!
    const [code, type] = Object.entries(quiz.types)[0]
    const model: CertificateModel = {
      species: 'cat',
      name: '团子',
      brand: quiz.copy.certificateBrand,
      heading: quiz.copy.certificateTitle,
      leadBefore: '兹认定',
      leadAfter: '为',
      scan: quiz.copy.scan,
      serialLabel: quiz.copy.serial,
      note: quiz.copy.certificateNote,
      title: type.title,
      code,
      tag: quiz.axes[0].tags![0],
      comment: type.comment,
      axes: quiz.axes.map((a) => ({ label: a.label, pole: a.poles[0] })),
      serial: '0123ABCD',
      dateText: '二〇二六年十二月二十二日',
      url: 'https://example.invalid/cat/quiz',
    }
    await check('certificate', async () => (await renderCertificate(model)).png)
  })

  it('合盘图与座次图', async () => {
    const data = loadHepan('cat')!
    const engine = createChartEngine()
    const clock = { now: () => new Date('2026-12-23T04:00:00Z') }
    const pet = (id: string, name: string, year: number, month: number, day: number) => ({
      id,
      name,
      chart: engine.computeChart({ species: 'cat', name, sex: 'female', birth: { mode: 'exact', year, month, day } } as never, clock) as unknown as HepanPet['chart'],
      socialSide: 0 as const,
      answers: Array<0 | 1>(data.seats.questions.length).fill(0),
    })
    const pets = [pet('a', '团子', 2020, 3, 4), pet('b', '年糕', 2021, 7, 19), pet('c', '小黑', 2019, 11, 2)]
    const at = { date: '二〇二六年十二月二十三日', url: 'https://example.invalid/cat/hepan' }
    await check('hepan pair', async () => (await renderHepan(buildHepanModel(data, 'pair', pets.slice(0, 2), at))).png)
    await check('hepan seats', async () => (await renderHepan(buildHepanModel(data, 'seats', pets, at))).png)
  })
})
