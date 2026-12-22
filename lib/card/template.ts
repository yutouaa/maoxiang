// 卡片版式：只用 satori 支持的 Flexbox 子集（无 grid、无 calc()、无 z-index，层叠靠书写顺序）。
// 每个有文字的绝对定位容器都带 key="box:xxx"（固定宽高），render.ts 用它做溢出检测：容器里的文字不得超出容器。
import { CARD_HEIGHT, CARD_WIDTH, OG_HEIGHT, OG_WIDTH, PHOTO_WINDOW, QR_SIZE, REGIONS } from './geometry'
import { FONT_FAMILY_BODY, FONT_FAMILY_TITLE } from './fonts'
import type { CardModel, CardTheme } from './types'

export type Style = Record<string, string | number>
export interface El {
  type: string
  key?: string
  props: { style?: Style; children?: unknown; src?: string; width?: number; height?: number }
}

export const el = (style: Style, children?: unknown, key?: string): El => ({ type: 'div', ...(key ? { key } : {}), props: { style: { display: 'flex', ...style }, children } })
const img = (src: string, width: number, height: number): El => ({ type: 'img', props: { src, width, height, style: { display: 'flex' } } })
const text = (style: Style, s: string, key?: string): El => el(style, s, key)

/** 渲染前量好的字号与资源，模板本身不再做任何异步或度量 */
export interface CardLayoutInput {
  model: CardModel
  theme: CardTheme
  silhouetteUri: string
  qrUri: string
  nameSize: number
  quote: { text: string; cite: string | null; fontSize: number } | null
}

export const QUOTE_LINE_HEIGHT = 1.6
export const CITE_SIZE = 26

function seal(theme: CardTheme, title: string, box: number, glyph: number, style: Style): El {
  const { palette } = theme
  // 四字印：两列两行，逐字放，保证每个字的位置固定
  const chars = [...title].slice(0, 4)
  const cell = Math.floor((box - 16 - 6) / 2)
  return el(
    { width: box, height: box, background: palette.cinnabar, borderRadius: 6, padding: 8, ...style },
    el(
      { flex: 1, border: `3px solid ${palette.paper}`, flexWrap: 'wrap', alignContent: 'center', justifyContent: 'center', fontFamily: FONT_FAMILY_TITLE, fontSize: glyph, color: palette.paper, lineHeight: 1.05 },
      chars.map((c) => el({ width: cell, justifyContent: 'center' }, c)),
    ),
  )
}

export function frame(theme: { palette: Pick<CardTheme['palette'], 'gold' | 'goldDim'> }, w: number, h: number, inset: number): El[] {
  const { palette } = theme
  return [
    el({ position: 'absolute', left: inset, top: inset, width: w - inset * 2 - 4, height: h - inset * 2 - 4, border: `2px solid ${palette.gold}` }),
    el({ position: 'absolute', left: inset + 12, top: inset + 12, width: w - (inset + 12) * 2 - 2, height: h - (inset + 12) * 2 - 2, border: `1px solid ${palette.goldDim}` }),
  ]
}

function pillarsRow(input: CardLayoutInput, colWidth: number, ganzhiSize: number, noteSize: number, gap: number): El[] {
  const { model, theme } = input
  const { palette } = theme
  return model.pillars.map((p) =>
    el(
      { width: colWidth, flexDirection: 'column', alignItems: 'center', borderTop: `2px solid ${palette.goldDim}`, paddingTop: 10, marginLeft: gap },
      [
        text({ fontFamily: FONT_FAMILY_TITLE, fontSize: ganzhiSize, lineHeight: 1.15, color: palette.gold }, p.ganzhi),
        el({ marginTop: 4, fontFamily: FONT_FAMILY_BODY, fontSize: noteSize, lineHeight: 1.3 }, [
          text({ color: palette.elements[p.stemElement] }, `${[...p.ganzhi][0]}${p.stemElement}`),
          text({ color: palette.paperDim, margin: '0 6px' }, '·'),
          text({ color: palette.elements[p.branchElement] }, `${[...p.ganzhi][1]}${p.branchElement}`),
        ]),
        text({ marginTop: 2, fontFamily: FONT_FAMILY_BODY, fontSize: noteSize, lineHeight: 1.3, color: palette.paperDim, letterSpacing: 4 }, p.label),
      ],
    ),
  )
}

/** 雅号题款：「雅号」两字小字在上，名号大字竖排在下。satori 没有竖排，一字一个盒子往下摞 */
function titleColumn(input: CardLayoutInput, box: { left: number; top: number; width: number; height: number }, glyph: number): El | null {
  const { model, theme } = input
  if (!model.title || !theme.titles) return null
  const { palette } = theme
  const column = (chars: string, style: Style) => [...chars].map((c) => el({ justifyContent: 'center', width: box.width, ...style }, c))
  return el(
    { position: 'absolute', left: box.left, top: box.top, width: box.width, height: box.height, flexDirection: 'column', alignItems: 'center' },
    [
      ...column(theme.titles.label, { fontSize: Math.round(glyph * 0.42), lineHeight: 1.35, color: palette.paperDim }),
      el({ width: 2, height: Math.round(glyph * 0.6), marginTop: 8, marginBottom: 10, backgroundColor: palette.cinnabar }),
      ...column(model.title, { fontFamily: FONT_FAMILY_TITLE, fontSize: glyph, lineHeight: 1.15, color: palette.gold }),
    ],
    'box:title',
  )
}

function quoteBlock(input: CardLayoutInput, regionKey: string, region: { left: number; top: number; width: number; height: number }, citeSize: number): El | null {
  const { quote, theme } = input
  if (!quote) return null
  const { palette } = theme
  return el(
    { position: 'absolute', left: region.left, top: region.top, width: region.width, height: region.height, flexDirection: 'column' },
    [
      text({ fontFamily: FONT_FAMILY_BODY, fontSize: quote.fontSize, lineHeight: QUOTE_LINE_HEIGHT, color: palette.paper, textWrap: 'balance' }, `「${quote.text}」`),
      quote.cite ? text({ marginTop: 10, fontFamily: FONT_FAMILY_BODY, fontSize: citeSize, lineHeight: 1.3, color: palette.gold, letterSpacing: 2 }, `—— ${quote.cite}`) : null,
    ].filter(Boolean),
    regionKey,
  )
}

/** 主卡 1080×1440 */
export function buildCardTree(input: CardLayoutInput): El {
  const { model, theme } = input
  const { palette, brand, labels } = theme
  const W = PHOTO_WINDOW
  return el(
    {
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      position: 'relative',
      backgroundColor: palette.ink,
      backgroundImage: `radial-gradient(circle at 50% 28%, ${palette.ink2} 0%, ${palette.ink} 72%)`,
      color: palette.paper,
      fontFamily: FONT_FAMILY_BODY,
    },
    [
      ...frame(theme, CARD_WIDTH, CARD_HEIGHT, 36),
      // 页眉：站名与副题；右上角命格印
      el({ position: 'absolute', left: 100, top: 92, flexDirection: 'column' }, [
        text({ fontFamily: FONT_FAMILY_TITLE, fontSize: 64, lineHeight: 1.1, color: palette.gold, letterSpacing: 14 }, brand.name),
        text({ marginTop: 8, fontSize: 24, lineHeight: 1.3, color: palette.paperDim, letterSpacing: 4 }, brand.tagline),
      ]),
      seal(theme, model.fateTitle, 116, 44, { position: 'absolute', right: 100, top: 92 }),
      // 照片窗口：模板里画剪影；浏览器合成时这块会被挖空，在下面垫照片
      el(
        {
          position: 'absolute',
          left: W.x,
          top: W.y,
          width: W.width,
          height: W.height,
          boxSizing: 'border-box',
          border: `${W.border}px solid ${palette.gold}`,
          borderRadius: W.radius,
          backgroundColor: palette.ink2,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        },
        img(input.silhouetteUri, 380, 418),
      ),
      titleColumn(input, REGIONS.title, 52),
      // 名字
      el({ position: 'absolute', ...REGIONS.name, alignItems: 'center', justifyContent: 'center' }, text({ fontFamily: FONT_FAMILY_TITLE, fontSize: input.nameSize, lineHeight: 1.2, letterSpacing: 6, color: palette.paper }, model.name), 'box:name'),
      // 三柱
      el({ position: 'absolute', ...REGIONS.pillars, justifyContent: 'space-between' }, pillarsRow(input, 240, 52, 22, 0), 'box:pillars'),
      // 引文与出处
      quoteBlock(input, 'box:quote', REGIONS.quote, CITE_SIZE),
      // 二维码
      el({ position: 'absolute', ...REGIONS.qr, flexDirection: 'column' }, img(input.qrUri, QR_SIZE, QR_SIZE)),
      el({ position: 'absolute', left: REGIONS.qr.left - 20, top: REGIONS.qr.top + QR_SIZE + 8, width: QR_SIZE + 40, justifyContent: 'center' }, text({ fontSize: 18, lineHeight: 1.3, color: palette.paperDim, letterSpacing: 1 }, labels.scan)),
      // 页脚声明
      el({ position: 'absolute', ...REGIONS.footer, justifyContent: 'center', alignItems: 'center' }, text({ fontSize: 20, lineHeight: 1.3, color: palette.paperDim, letterSpacing: 3 }, labels.disclaimer)),
    ].filter(Boolean),
  )
}

/** OG 预览图 1200×630：左剪影、右文字。不含照片。 */
export function buildOgTree(input: CardLayoutInput): El {
  const { model, theme } = input
  const { palette, brand, labels } = theme
  const col = { left: 540, width: 590 }
  return el(
    {
      width: OG_WIDTH,
      height: OG_HEIGHT,
      position: 'relative',
      backgroundColor: palette.ink,
      backgroundImage: `radial-gradient(circle at 28% 45%, ${palette.ink2} 0%, ${palette.ink} 70%)`,
      color: palette.paper,
      fontFamily: FONT_FAMILY_BODY,
    },
    [
      ...frame(theme, OG_WIDTH, OG_HEIGHT, 20),
      el(
        { position: 'absolute', left: 72, top: 72, width: 420, height: 486, boxSizing: 'border-box', border: `5px solid ${palette.gold}`, borderRadius: 26, backgroundColor: palette.ink2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
        img(input.silhouetteUri, 300, 330),
      ),
      // 链接预览图没有照片合成，题款放在剪影框左侧的空白里
      titleColumn(input, { left: 84, top: 96, width: 44, height: 420 }, 34),
      el({ position: 'absolute', left: col.left, top: 70, width: col.width, alignItems: 'center' }, [
        text({ fontFamily: FONT_FAMILY_TITLE, fontSize: 40, lineHeight: 1.2, color: palette.gold, letterSpacing: 10 }, brand.name),
        text({ marginLeft: 18, fontSize: 20, lineHeight: 1.3, color: palette.paperDim, letterSpacing: 3 }, brand.tagline),
      ]),
      el({ position: 'absolute', left: col.left, top: 132, width: col.width - 104, height: 100, alignItems: 'center' }, text({ fontFamily: FONT_FAMILY_TITLE, fontSize: input.nameSize, lineHeight: 1.2, letterSpacing: 4, color: palette.paper }, model.name), 'box:name'),
      seal(theme, model.fateTitle, 84, 32, { position: 'absolute', right: 70, top: 130 }),
      el({ position: 'absolute', left: col.left, top: 252, width: col.width, height: 124, justifyContent: 'space-between' }, pillarsRow(input, 184, 40, 20, 0), 'box:pillars'),
      quoteBlock(input, 'box:quote', { left: col.left, top: 404, width: col.width, height: 130 }, 22),
      el({ position: 'absolute', left: col.left, top: 560, width: col.width, height: 24 }, text({ fontSize: 18, lineHeight: 1.3, color: palette.paperDim, letterSpacing: 2 }, labels.disclaimer)),
    ].filter(Boolean),
  )
}
