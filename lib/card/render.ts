import satori from 'satori'
import { renderAsync } from '@resvg/resvg-js'
import { CARD_HEIGHT, CARD_WIDTH, OG_HEIGHT, OG_WIDTH, QR_SIZE, REGIONS } from './geometry'
import { loadCardArt, loadCoatScene } from './art'
import { FONT_FAMILY_QUOTE, FONT_FAMILY_TITLE, loadCardFonts } from './fonts'
import { fitBlock, fitSingleLine } from './measure'
import { encodePng } from './png'
import { qrDataUri } from './qr'
import { buildCardTree, buildOgTree, CITE_SIZE, QUOTE_LINE_HEIGHT, type CardLayoutInput } from './template'
import { loadTheme, silhouetteDataUri } from './theme'
import type { CardModel } from './types'

export type CardVariant = 'card' | 'og'

export interface Overflow {
  region: string
  reason: string
  box: { left: number; top: number; width: number; height: number }
}

export interface RenderResult {
  png: Buffer
  width: number
  height: number
  variant: CardVariant
  /** 溢出检测结果；正常为空数组。出现溢出不会让出图失败，由调用方记日志或在测试里断言。 */
  overflows: Overflow[]
  /** 实际采用的引文；与 model.quote 不同说明引文放不下、退回了题词 */
  quoteUsed: 'model' | 'fallback' | 'none'
  /** resvgMs 含光栅化与 PNG 编码两步 */
  timings: { layoutMs: number; satoriMs: number; resvgMs: number }
}

const NAME_SIZES = {
  card: range(84, 44, 4),
  og: range(72, 32, 4),
}
const QUOTE_SIZES = {
  card: [40, 36, 32, 30, 28, 26],
  og: [30, 28, 26, 24, 22, 20],
}

function range(from: number, to: number, step: number): number[] {
  const out: number[] = []
  for (let v = from; v >= to; v -= step) out.push(v)
  return out
}

export async function renderCard(model: CardModel, variant: CardVariant = 'card'): Promise<RenderResult> {
  const t0 = performance.now()
  const og = variant === 'og'
  const [fonts, { theme, silhouetteSvg }, backdropUri] = await Promise.all([loadCardFonts(), loadTheme(model.species), loadCardArt(og ? 'og' : 'card')])
  const coatGroup = model.coatGroup in theme.silhouette.groups ? model.coatGroup : theme.silhouette.defaultGroup
  const photoScene = await loadCoatScene(model.species, coatGroup)

  const nameMaxWidth = og ? 456 : REGIONS.name.width - 12
  const nameFit = await fitSingleLine(model.name, { fontFamily: FONT_FAMILY_TITLE, lineHeight: 1.2, letterSpacing: og ? 4 : 6 }, NAME_SIZES[variant], nameMaxWidth, fonts.satoriFonts)

  const quoteRegion = og ? { width: 582, height: 130 } : { width: REGIONS.quote.width, height: REGIONS.quote.height }
  const citeHeight = (cite: string | null) => (cite ? 10 + (og ? 22 : CITE_SIZE) * 1.3 : 0)
  let quote: CardLayoutInput['quote'] = null
  let quoteUsed: RenderResult['quoteUsed'] = 'none'
  const candidates: { text: string; cite: string | null; used: RenderResult['quoteUsed'] }[] = []
  if (model.quote) candidates.push({ ...model.quote, used: 'model' })
  candidates.push({ text: theme.fallbackQuote.text, cite: null, used: 'fallback' })
  for (const c of candidates) {
    const fit = await fitBlock(`「${c.text}」`, { fontFamily: FONT_FAMILY_QUOTE, lineHeight: QUOTE_LINE_HEIGHT }, QUOTE_SIZES[variant], quoteRegion.width, quoteRegion.height - citeHeight(c.cite), fonts.satoriFonts)
    if (fit.fits) {
      quote = { text: c.text, cite: c.cite, fontSize: fit.fontSize }
      quoteUsed = c.used
      break
    }
  }

  const layout: CardLayoutInput = {
    model,
    theme,
    backdropUri,
    sceneUri: photoScene ?? (await loadCardArt('scene')),
    silhouetteUri: photoScene ? null : silhouetteDataUri(silhouetteSvg, theme.silhouette.groups[coatGroup]),
    qrUri: qrDataUri(model.shareUrl, QR_SIZE, theme.palette.ink, theme.palette.paper),
    nameSize: nameFit.fontSize,
    quote,
  }
  const [width, height] = og ? [OG_WIDTH, OG_HEIGHT] : [CARD_WIDTH, CARD_HEIGHT]
  const tree = og ? buildOgTree(layout) : buildCardTree(layout)
  const t1 = performance.now()

  const nodes: DetectedNode[] = []
  const svg = await satori(tree as never, { width, height, fonts: fonts.satoriFonts, onNodeDetected: (n) => nodes.push(n) })
  const t2 = performance.now()
  // 文字在 SVG 里已是路径，不需要系统字体；关掉系统字体扫描，冷启动快很多
  // 异步出图：同步 render() 每张卡会堵住事件循环约 100 到 150 毫秒，流式解读的响应也跟着卡。
  // PNG 编码也不用 asPng()（同步，约 90 毫秒压在主线程上），改走 sharp 的线程池编码，见 png.ts；解码后的像素与 asPng() 逐字节相同
  const png = await encodePng(await renderAsync(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: false } }))
  const t3 = performance.now()

  return {
    png,
    width,
    height,
    variant,
    overflows: findOverflows(nodes, width, height, nameFit.fits, SAFE[variant]),
    quoteUsed,
    timings: { layoutMs: t1 - t0, satoriMs: t2 - t1, resvgMs: t3 - t2 },
  }
}

interface DetectedNode {
  left: number
  top: number
  width: number
  height: number
  key?: string | number
  textContent?: string
}

const EPS = 0.75
const SAFE = { card: 56, og: 44 } // 内框以内才算安全区

/**
 * 溢出检测，两条规则：
 * 1. 文字必须落在内框安全区里；
 * 2. 带 key="box:xxx" 的固定宽高容器，里面的文字不得超出容器的右边和下边。
 */
export function findOverflows(nodes: DetectedNode[], width: number, height: number, nameFits = true, safe: number = SAFE.card): Overflow[] {
  const boxes = nodes.filter((n) => typeof n.key === 'string' && (n.key as string).startsWith('box:'))
  const out: Overflow[] = []
  if (!nameFits) {
    const b = boxes.find((r) => r.key === 'box:name')
    if (b) out.push({ region: 'name', reason: '名字在最小字号下仍超宽', box: b })
  }
  for (const n of nodes) {
    if (!n.textContent) continue
    const box = { left: n.left, top: n.top, width: n.width, height: n.height }
    if (box.left < safe - EPS || box.top < safe - EPS || box.left + box.width > width - safe + EPS || box.top + box.height > height - safe + EPS) {
      out.push({ region: 'safe-area', reason: '文字越出安全区', box })
    }
    // 包含该文字左上角的最小容器
    const host = boxes
      .filter((b) => n.left >= b.left - EPS && n.top >= b.top - EPS && n.left < b.left + b.width && n.top < b.top + b.height)
      .sort((a, b) => a.width * a.height - b.width * b.height)[0]
    if (host && (n.left + n.width > host.left + host.width + EPS || n.top + n.height > host.top + host.height + EPS)) {
      out.push({ region: String(host.key).replace('box:', ''), reason: '文字超出所在区域', box })
    }
  }
  return out
}
