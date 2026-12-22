// 服务端出图用的字体。字体文件由 scripts/fonts 在构建期生成（npm run fonts:ensure，predev/prebuild/pretest 会自动跑）。
import { promises as fs } from 'node:fs'
import path from 'node:path'

/** satori 的字体族名，和网页同一套分工：标题、名字、干支用半粗宋体，说明用常规宋体，古籍引文用楷体。缺的字都回退到 Song。 */
export const FONT_FAMILY_TITLE = 'SongTitle, Song'
export const FONT_FAMILY_BODY = 'Song'
export const FONT_FAMILY_QUOTE = 'Kai, Song'

export interface SatoriFont {
  name: string
  data: Buffer
  weight: 400 | 900
  style: 'normal'
}

export interface CardFonts {
  satoriFonts: SatoriFont[]
  /** 标题字体能渲染的字符（含回退到正文字体的字符），用来过滤宠物名 */
  renderable: Set<string>
}

const FILES = {
  body: { ttf: 'NotoSerifSC-Regular.ttf', glyphs: 'NotoSerifSC-Regular.glyphs.txt', name: 'Song', weight: 400 },
  title: { ttf: 'NotoSerifSC-SemiBold.ttf', glyphs: 'NotoSerifSC-SemiBold.glyphs.txt', name: 'SongTitle', weight: 400 },
  quote: { ttf: 'LXGWWenKai-Regular.ttf', glyphs: 'LXGWWenKai-Regular.glyphs.txt', name: 'Kai', weight: 400 },
  /** 宋体特粗（与正文同族，字重 900），只给认定书的固定大标题用 */
  display: { ttf: 'NotoSerifSC-Black.ttf', glyphs: 'NotoSerifSC-Black.glyphs.txt', name: 'Song', weight: 900 },
} as const

let cache: Promise<CardFonts> | null = null

export function fontDir(): string {
  return process.env.CARD_FONT_DIR ?? path.join(process.cwd(), 'lib', 'card', 'fonts')
}

async function readFont(dir: string, spec: (typeof FILES)[keyof typeof FILES]): Promise<{ font: SatoriFont; glyphs: string }> {
  try {
    const [data, glyphs] = await Promise.all([fs.readFile(path.join(dir, spec.ttf)), fs.readFile(path.join(dir, spec.glyphs), 'utf8')])
    return { font: { name: spec.name, data, weight: spec.weight, style: 'normal' }, glyphs }
  } catch (e) {
    throw new Error(`找不到分享卡字体（${spec.ttf}）。请先运行 npm run fonts:build。原因：${(e as Error).message}`)
  }
}

/** 读一次后缓存在进程里，不会每次出图都读盘。 */
export function loadCardFonts(): Promise<CardFonts> {
  if (!cache) {
    const dir = fontDir()
    cache = Promise.all([readFont(dir, FILES.body), readFont(dir, FILES.title), readFont(dir, FILES.quote), readFont(dir, FILES.display)])
      .then(([body, title, quote, display]) => ({
        // 标题字体放前面：satori 同一字符优先取靠前的字体
        satoriFonts: [title.font, quote.font, body.font, display.font],
        renderable: new Set([...body.glyphs, ...title.glyphs]),
      }))
      .catch((e) => {
        cache = null // 失败不缓存，补好字体后下次请求就能恢复
        throw e
      })
  }
  return cache
}

export function resetFontCacheForTest() {
  cache = null
}
