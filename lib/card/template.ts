// 分享卡版式，和网页同一套绛红花卷：上半绢地花卉，照片窗口像裱在花前的画心；下半红绫，放名字、三柱、引文。
// 只用 satori 支持的 Flexbox 子集（无 grid、无 calc()、无 z-index，层叠靠书写顺序）。
// 每个有文字的绝对定位容器都带 key="box:xxx"（固定宽高），render.ts 用它做溢出检测：容器里的文字不得超出容器。
import { CARD_HEIGHT, CARD_WIDTH, OG_HEIGHT, OG_WIDTH, PHOTO_WINDOW, QR_SIZE, REGIONS } from './geometry'
import { FONT_FAMILY_BODY, FONT_FAMILY_QUOTE, FONT_FAMILY_TITLE } from './fonts'
import type { CardModel, CardTheme } from './types'

export type Style = Record<string, string | number>
export interface El {
  type: string
  key?: string
  props: { style?: Style; children?: unknown; src?: string; width?: number; height?: number }
}

export const el = (style: Style, children?: unknown, key?: string): El => ({ type: 'div', ...(key ? { key } : {}), props: { style: { display: 'flex', ...style }, children } })
const img = (src: string, width: number, height: number, style: Style = {}): El => ({ type: 'img', props: { src, width, height, style: { display: 'flex', ...style } } })
const text = (style: Style, s: string, key?: string): El => el(style, s, key)

/**
 * 整张画布的底图，写成根节点的背景而不是一个铺满的 <img>：satori 对每个 <img> 都加一道整幅的 clip-path 与 mask，
 * 铺满画布时是空操作，却让 resvg 多分配两个整画布图层（每张约 35 到 45 毫秒）。背景图的像素与 <img> 逐位相同。
 * 没有底图时不设背景。
 */
export const backdrop = (uri: string | null, width: number, height: number): Style => (uri ? { backgroundImage: `url(${uri})`, backgroundSize: `${width}px ${height}px` } : {})

/** 渲染前量好的字号与资源，模板本身不再做任何异步或度量 */
export interface CardLayoutInput {
  model: CardModel
  theme: CardTheme
  /** 整张卡的底图 */
  backdropUri: string | null
  /** 照片窗口里没放照片时的画，640×600 */
  sceneUri: string
  /** 物种没有登记照片时，画里坐一个剪影；有照片时画里已经有了，为 null */
  silhouetteUri: string | null
  qrUri: string
  nameSize: number
  quote: { text: string; cite: string | null; fontSize: number } | null
}

export const QUOTE_LINE_HEIGHT = 1.6
export const CITE_SIZE = 26

/** 名字用的亮金，和网页大标题同一个颜色 */
const TITLE_GOLD = '#f3d79b'
/** 日柱是命主自己：实金一块，和网页的牌子一样 */
const SELF_FILL = 'linear-gradient(180deg, #e7c37d 0%, #c99b48 100%)'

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

/**
 * 一道矩形线框，画成四条实心色带（上、下各一条通宽，左、右各一条夹在中间），不用 border。
 * 外缘矩形是 left、top、width、height，线宽 line，坐标都是整数、颜色不透明，所以光栅化出来的像素与 border 版逐位相同。
 * 为什么不用 border：satori 给每道 border 输出一条整幅大小的 clip-path，resvg 为它分配整张画布的图层，一道框约 25 毫秒；
 * 四条实心色带就是四个 <rect>，没有 clip。带圆角的 border（照片窗口、画心边、三柱牌、印章）画法不同，不能这样换。
 */
function outline(box: { left: number; top: number; width: number; height: number }, line: number, color: string): El[] {
  const { left, top, width, height } = box
  const strip = (l: number, t: number, w: number, h: number) => el({ position: 'absolute', left: l, top: t, width: w, height: h, backgroundColor: color })
  return [
    strip(left, top, width, line),
    strip(left, top + height - line, width, line),
    strip(left, top + line, line, height - line * 2),
    strip(left + width - line, top + line, line, height - line * 2),
  ]
}

/** 双线金框：外一道 2px、内一道 1px，间隔 10px。 */
export function frame(theme: { palette: Pick<CardTheme['palette'], 'gold' | 'goldDim'> }, w: number, h: number, inset: number): El[] {
  const { palette } = theme
  const inner = inset + 10
  return [
    ...outline({ left: inset, top: inset, width: w - inset * 2, height: h - inset * 2 }, 2, palette.goldDim),
    ...outline({ left: inner, top: inner, width: w - inner * 2, height: h - inner * 2 }, 1, palette.goldDim),
  ]
}

interface PlaqueSize {
  width: number
  height: number
  ganzhi: number
  note: number
}

/** 三柱：三块牌子，柱名在上、干支大字居中、五行在下 */
function pillarsRow(input: CardLayoutInput, size: PlaqueSize): El[] {
  const { model, theme } = input
  const { palette } = theme
  return model.pillars.map((p) => {
    const self = p.key === 'day'
    const [stem, branch] = [...p.ganzhi]
    return el(
      {
        width: size.width,
        height: size.height,
        boxSizing: 'border-box',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        border: `2px solid ${palette.goldDim}`,
        borderRadius: 8,
        ...(self ? { backgroundImage: SELF_FILL } : { backgroundColor: palette.ink2 }),
      },
      [
        text({ fontSize: size.note, lineHeight: 1.3, letterSpacing: 4, paddingLeft: 4, color: self ? palette.ink : palette.paperDim }, p.label),
        text({ fontFamily: FONT_FAMILY_TITLE, fontSize: size.ganzhi, lineHeight: 1.18, letterSpacing: 4, paddingLeft: 4, color: self ? palette.ink : palette.paper }, p.ganzhi),
        el({ fontSize: size.note, lineHeight: 1.3 }, [
          text({ color: self ? palette.ink : palette.elements[p.stemElement] }, `${stem}${p.stemElement}`),
          text({ marginLeft: 14, color: self ? palette.ink : palette.elements[p.branchElement] }, `${branch}${p.branchElement}`),
        ]),
      ],
    )
  })
}

/** 雅号的题签：贴在画旁的一条纸签，「雅号」两字小字在上，名号大字竖排在下。satori 没有竖排，一字一个盒子往下摞 */
function titleColumn(input: CardLayoutInput, box: { left: number; top: number; width: number; height: number }, glyph: number): El | null {
  const { model, theme } = input
  if (!model.title || !theme.titles) return null
  const { palette } = theme
  const column = (chars: string, style: Style) => [...chars].map((c) => el({ justifyContent: 'center', width: box.width - 12, ...style }, c))
  return el(
    { position: 'absolute', left: box.left, top: box.top, width: box.width, height: box.height },
    el(
      { alignSelf: 'flex-start', width: box.width, boxSizing: 'border-box', padding: 4, backgroundColor: palette.paper, border: `2px solid ${palette.goldDim}` },
      el({ flexDirection: 'column', alignItems: 'center', flex: 1, paddingTop: 12, paddingBottom: 14 }, [
        ...column(theme.titles.label, { fontSize: Math.round(glyph * 0.42), lineHeight: 1.3, color: palette.cinnabar }),
        el({ width: Math.round(glyph * 0.7), height: 1, marginTop: 10, marginBottom: 8, backgroundColor: palette.goldDim }),
        ...column(model.title, { fontFamily: FONT_FAMILY_TITLE, fontSize: glyph, lineHeight: 1.18, color: palette.ink }),
      ]),
    ),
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
      text({ fontFamily: FONT_FAMILY_QUOTE, fontSize: quote.fontSize, lineHeight: QUOTE_LINE_HEIGHT, color: palette.paper, textWrap: 'balance' }, `「${quote.text}」`),
      quote.cite ? text({ marginTop: 10, fontFamily: FONT_FAMILY_BODY, fontSize: citeSize, lineHeight: 1.3, color: palette.gold, letterSpacing: 2 }, quote.cite) : null,
    ].filter(Boolean),
    regionKey,
  )
}

/** 照片窗口里的画：花丛前坐着这一毛色的那一位。scale 是画相对原稿（640×600）的倍数，画贴着窗口底边、左右居中裁 */
function picture(input: CardLayoutInput, win: { width: number; height: number; border: number }, scale: number): El[] {
  const w = 640 * scale
  const h = 600 * scale
  const left = (win.width - w) / 2 - win.border
  const top = win.height - h - win.border
  const figure = { width: 380 * scale, height: 418 * scale }
  return [
    img(input.sceneUri, w, h, { position: 'absolute', left, top }),
    ...(input.silhouetteUri ? [img(input.silhouetteUri, figure.width, figure.height, { position: 'absolute', left: left + (w - figure.width) / 2, top: top + h - figure.height })] : []),
  ]
}

/** 主卡 1080×1440 */
export function buildCardTree(input: CardLayoutInput): El {
  const { model, theme } = input
  const { palette, brand, labels } = theme
  const W = PHOTO_WINDOW
  const mat = 14
  return el(
    {
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      position: 'relative',
      backgroundColor: palette.ink,
      ...backdrop(input.backdropUri, CARD_WIDTH, CARD_HEIGHT),
      color: palette.paper,
      fontFamily: FONT_FAMILY_BODY,
    },
    [
      ...frame(theme, CARD_WIDTH, CARD_HEIGHT, 30),
      // 页眉：站名与副题；右上角命格印
      el({ position: 'absolute', left: 100, top: 84, flexDirection: 'column' }, [
        text({ fontFamily: FONT_FAMILY_TITLE, fontSize: 66, lineHeight: 1.15, color: palette.ink, letterSpacing: 12 }, brand.name),
        text({ marginTop: 6, fontSize: 24, lineHeight: 1.3, color: palette.ink, opacity: 0.78, letterSpacing: 4 }, brand.tagline),
      ]),
      seal(theme, model.fateTitle, 116, 42, { position: 'absolute', right: 100, top: 84 }),
      // 画心四周留一圈纸边，外面一道细金线
      el({ position: 'absolute', left: W.x - mat, top: W.y - mat, width: W.width + mat * 2, height: W.height + mat * 2, boxSizing: 'border-box', border: `1px solid ${palette.goldDim}`, borderRadius: W.radius + 6, backgroundColor: palette.paper }),
      // 照片窗口：模板里画默认的那一位；浏览器合成时这块会被挖空，在下面垫照片
      el(
        { position: 'absolute', left: W.x, top: W.y, width: W.width, height: W.height, boxSizing: 'border-box', border: `${W.border}px solid ${palette.goldDim}`, borderRadius: W.radius, backgroundColor: palette.ink2, overflow: 'hidden' },
        picture(input, W, 1),
      ),
      titleColumn(input, REGIONS.title, 50),
      // 名字
      el({ position: 'absolute', ...REGIONS.name, alignItems: 'center', justifyContent: 'center' }, text({ fontFamily: FONT_FAMILY_TITLE, fontSize: input.nameSize, lineHeight: 1.2, letterSpacing: 6, color: TITLE_GOLD }, model.name), 'box:name'),
      // 三柱
      el({ position: 'absolute', ...REGIONS.pillars, justifyContent: 'space-between' }, pillarsRow(input, { width: 280, height: REGIONS.pillars.height, ganzhi: 54, note: 21 }), 'box:pillars'),
      // 引文与出处
      quoteBlock(input, 'box:quote', REGIONS.quote, CITE_SIZE),
      // 二维码
      el({ position: 'absolute', left: REGIONS.qr.left - 6, top: REGIONS.qr.top - 6, width: QR_SIZE + 12, height: QR_SIZE + 12, boxSizing: 'border-box', padding: 6, borderRadius: 8, backgroundColor: palette.paper }, img(input.qrUri, QR_SIZE, QR_SIZE)),
      el({ position: 'absolute', left: REGIONS.qr.left - 20, top: REGIONS.qr.top + QR_SIZE + 14, width: QR_SIZE + 40, justifyContent: 'center' }, text({ fontSize: 18, lineHeight: 1.3, color: palette.paperDim, letterSpacing: 1 }, labels.scan)),
      // 页脚声明
      el({ position: 'absolute', ...REGIONS.footer, justifyContent: 'center', alignItems: 'center' }, text({ fontSize: 20, lineHeight: 1.3, color: palette.paperDim, letterSpacing: 3 }, labels.disclaimer)),
    ].filter(Boolean),
  )
}

/** OG 预览图 1200×630：左边一幅画、右边文字。不含照片。 */
export function buildOgTree(input: CardLayoutInput): El {
  const { model, theme } = input
  const { palette, brand, labels } = theme
  const col = { left: 548, width: 582 }
  const win = { width: 420, height: 486, border: 4 }
  return el(
    {
      width: OG_WIDTH,
      height: OG_HEIGHT,
      position: 'relative',
      backgroundColor: palette.ink,
      ...backdrop(input.backdropUri, OG_WIDTH, OG_HEIGHT),
      color: palette.paper,
      fontFamily: FONT_FAMILY_BODY,
    },
    [
      ...frame(theme, OG_WIDTH, OG_HEIGHT, 20),
      el({ position: 'absolute', left: 62, top: 62, width: 440, height: 506, boxSizing: 'border-box', border: `1px solid ${palette.goldDim}`, borderRadius: 16, backgroundColor: palette.paper }),
      el(
        { position: 'absolute', left: 72, top: 72, width: win.width, height: win.height, boxSizing: 'border-box', border: `${win.border}px solid ${palette.goldDim}`, borderRadius: 10, backgroundColor: palette.ink2, overflow: 'hidden' },
        picture(input, win, 0.82),
      ),
      // 链接预览图没有照片合成，题签贴在画的左上角
      titleColumn(input, { left: 90, top: 92, width: 56, height: 440 }, 34),
      el({ position: 'absolute', left: col.left, top: 66, width: col.width, alignItems: 'center' }, [
        text({ fontFamily: FONT_FAMILY_TITLE, fontSize: 38, lineHeight: 1.2, color: palette.gold, letterSpacing: 8 }, brand.name),
        text({ marginLeft: 18, fontSize: 20, lineHeight: 1.3, color: palette.paperDim, letterSpacing: 3 }, brand.tagline),
      ]),
      el({ position: 'absolute', left: col.left, top: 128, width: col.width - 104, height: 100, alignItems: 'center' }, text({ fontFamily: FONT_FAMILY_TITLE, fontSize: input.nameSize, lineHeight: 1.2, letterSpacing: 4, color: TITLE_GOLD }, model.name), 'box:name'),
      seal(theme, model.fateTitle, 84, 30, { position: 'absolute', right: 70, top: 132 }),
      el({ position: 'absolute', left: col.left, top: 246, width: col.width, height: 134, justifyContent: 'space-between' }, pillarsRow(input, { width: 184, height: 134, ganzhi: 46, note: 20 }), 'box:pillars'),
      quoteBlock(input, 'box:quote', { left: col.left, top: 404, width: col.width, height: 130 }, 22),
      el({ position: 'absolute', left: col.left, top: 548, width: col.width, height: 24 }, text({ fontSize: 18, lineHeight: 1.3, color: palette.paperDim, letterSpacing: 2 }, labels.disclaimer)),
    ].filter(Boolean),
  )
}
