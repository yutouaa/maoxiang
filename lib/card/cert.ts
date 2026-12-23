// 认定书（趣味测试的结果卡，1080×1440）：绢地花卉长卷、绛红大标题、缠枝花边压着的红绫底板、金字称号、方印。
// 这里只出花卷、文字和底板，中间留给猫：猫在浏览器里贴上去（lib/card/compose.ts），摆法见 geometry.ts 的 CERT_SCENE。
// 图里不含照片，也不含任何生日。
import satori from 'satori'
import { renderAsync } from '@resvg/resvg-js'
import { loadCardArt } from './art'
import { CARD_HEIGHT, CARD_WIDTH, CERT_SCENE } from './geometry'
import { FONT_FAMILY_BODY, FONT_FAMILY_QUOTE, loadCardFonts } from './fonts'
import { fitSingleLine } from './measure'
import { encodePng } from './png'
import { qrDataUri } from './qr'
import { backdrop, el, type El, type Style } from './template'
import { findOverflows, type Overflow } from './render'

export interface CertificateModel {
  species: string
  /** 已过滤过的宠物名 */
  name: string
  /** 版面上的固定文字，来自题库文件与物种的卡片配置 */
  brand: string
  heading: string
  leadBefore: string
  leadAfter: string
  scan: string
  serialLabel: string
  note: string
  title: string
  code: string
  tag: string | null
  comment: string
  axes: { label: string; pole: string }[]
  serial: string
  /** 落款日期，汉字写法 */
  dateText: string
  /** 二维码内容：测试入口页 */
  url: string
}

/** 认定书配色，与 app/theme.css 同一套（绛红花卷）。 */
export const CERT_COLORS = {
  page: '#f7eee9',
  card: '#fffaf6',
  ink: '#3b171c',
  deep: '#5f1420',
  cream: '#fbeee2',
  gold: '#edc987',
  gilt: '#c39a4e',
  cinnabar: '#a3212f',
} as const

export const HEADING_TEXT = 'linear-gradient(180deg, #b02a39, #741521)'
export const TITLE_TEXT = 'linear-gradient(180deg, #f6e0ae, #d0a353)'
const NAME_SIZES = [48, 44, 40, 36, 32, 28]
const NAME_MAX_WIDTH = 520
const COMMENT_SIZES = [28, 26, 24, 22]
const COMMENT_MAX_WIDTH = 920
/** 这一版没有内框，文字离画布边缘留这么多就行 */
const SAFE_EDGE = 14

const img = (src: string, width: number, height: number): El => ({ type: 'img', props: { src, width, height, style: { display: 'flex' } } })
const abs = (style: Style, children?: unknown, key?: string): El => el({ position: 'absolute', ...style }, children, key)
const center: Style = { justifyContent: 'center', alignItems: 'center' }
const heavy: Style = { fontFamily: FONT_FAMILY_BODY, fontWeight: 900 }
const gradientText = (image: string): Style => ({ color: 'transparent', backgroundImage: image, backgroundClip: 'text' })
const alpha = (hex: string, a: number) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')},${a})`

/** 页眉：和网站页头一样的小方印加站内栏目名。合盘图用同一套页眉、大标题、方印和页脚。 */
export function brandMark(brand: string): El {
  const C = CERT_COLORS
  return abs({ left: 0, top: 38, width: CARD_WIDTH, height: 48, ...center }, [
    el({ width: 40, height: 40, backgroundColor: C.cinnabar, ...center }, el({ width: 32, height: 32, border: `1px solid ${alpha(C.cream, 0.8)}`, ...center }, el({ ...heavy, fontSize: 22, lineHeight: 1.2, color: C.cream }, '相'))),
    el({ ...heavy, marginLeft: 16, fontSize: 28, lineHeight: 1.3, letterSpacing: 8, color: C.ink }, brand),
  ], 'box:brand')
}

export function cardHeading(text: string, fontSize = 176): El {
  return abs(
    { left: 40, top: 96, width: 1000, height: 214, ...center },
    el({ ...heavy, fontSize, lineHeight: 1.15, letterSpacing: 10, paddingLeft: 10, ...gradientText(HEADING_TEXT) }, text),
    'box:heading',
  )
}

/** 压在底板上沿的方印：大字在上，下面一行小字。没有大字时小字放大居中。 */
export function sealStamp(at: { cx: number; cy: number; size: number; angle: number }, big: string | null, small: string): El {
  const C = CERT_COLORS
  const { cx, cy, size, angle } = at
  const inner = size - 18
  return abs(
    { left: cx - size / 2, top: cy - size / 2, width: size, height: size, backgroundColor: C.cinnabar, boxShadow: '0 12px 26px rgba(40,6,12,0.38)', transform: `rotate(${angle}deg)`, ...center },
    el({ width: inner, height: inner, border: `2px solid ${alpha(C.gold, 0.95)}`, flexDirection: 'column', ...center }, [
      big ? el({ ...heavy, fontSize: [...big].length > 1 ? 52 : 68, lineHeight: 1.15, color: C.cream }, big) : null,
      el({ fontSize: big ? 22 : 36, lineHeight: 1.3, letterSpacing: 4, paddingLeft: 4, color: C.gold }, small),
    ]),
    'box:stamp',
  )
}

/** 左下二维码与两行说明，右下日期（认定书再加编号）。 */
export function cardFooter(f: { qrUri: string; scan: string; note: string; dateText: string; serial?: string }): El[] {
  const C = CERT_COLORS
  return [
    abs({ left: 80, top: 1356, width: 70, height: 70, backgroundColor: C.card, ...center }, img(f.qrUri, 66, 66)),
    abs({ left: 168, top: 1356, width: 480, height: 70, flexDirection: 'column', justifyContent: 'center' }, [
      el({ fontSize: 24, lineHeight: 1.3, color: C.cream }, f.scan),
      el({ marginTop: 4, fontSize: 18, lineHeight: 1.3, color: alpha(C.cream, 0.6) }, f.note),
    ], 'box:footer'),
    abs({ left: 660, top: 1356, width: 340, height: 70, flexDirection: 'column', justifyContent: 'center', alignItems: 'flex-end' }, [
      el({ fontSize: 22, lineHeight: 1.3, color: C.cream }, f.dateText),
      f.serial ? el({ marginTop: 4, fontSize: 18, lineHeight: 1.3, color: alpha(C.cream, 0.6) }, f.serial) : null,
    ], 'box:date'),
  ]
}

export function buildCertificateTree(model: CertificateModel, assets: { backgroundUri: string; qrUri: string; nameSize: number; commentSize: number }): El {
  const C = CERT_COLORS
  const rule = (top: number) => abs({ left: 80, top, width: 920, height: 1, backgroundColor: alpha(C.gilt, 0.6) })
  const lead = (text: string) => el({ fontSize: 30, lineHeight: 1.3, color: alpha(C.cream, 0.78) }, text)
  return el({ width: CARD_WIDTH, height: CARD_HEIGHT, position: 'relative', backgroundColor: C.page, ...backdrop(assets.backgroundUri, CARD_WIDTH, CARD_HEIGHT), color: C.ink, fontFamily: FONT_FAMILY_BODY }, [
    brandMark(model.brand),
    cardHeading(model.heading),

    abs(
      { left: 80, top: 1036, width: 920, height: 56, ...center },
      [lead(model.leadBefore), el({ marginLeft: 18, marginRight: 18, fontFamily: FONT_FAMILY_QUOTE, fontSize: assets.nameSize, lineHeight: 1.2, color: C.cream }, model.name), lead(model.leadAfter)],
      'box:lead',
    ),
    abs({ left: 40, top: 1092, width: 1000, height: 134, ...center }, el({ ...heavy, fontSize: 112, lineHeight: 1.18, letterSpacing: 12, paddingLeft: 12, ...gradientText(TITLE_TEXT) }, model.title), 'box:title'),
    abs({ left: 80, top: 1228, width: 920, height: 40, ...center }, el({ fontSize: assets.commentSize, lineHeight: 1.4, color: alpha(C.cream, 0.86) }, model.comment), 'box:comment'),

    // 四个维度各占一格：维度名小字，胜出的一端大字
    rule(1282),
    abs(
      { left: 80, top: 1290, width: 920, height: 48 },
      model.axes.map((a, i) =>
        el({ width: 920 / model.axes.length, ...center, borderLeft: `1px solid ${i ? alpha(C.gilt, 0.45) : 'rgba(0,0,0,0)'}` }, [
          el({ marginRight: 14, paddingTop: 5, fontSize: 22, lineHeight: 1.3, color: alpha(C.cream, 0.66) }, a.label),
          el({ ...heavy, fontSize: 34, lineHeight: 1.3, color: C.cream }, a.pole),
        ]),
      ),
      'box:axes',
    ),
    rule(1345),

    ...cardFooter({ qrUri: assets.qrUri, scan: model.scan, note: model.note, dateText: model.dateText, serial: `${model.serialLabel} ${model.serial}` }),
    sealStamp(CERT_SCENE.stamp, model.tag ? model.tag.replace(/\s/g, '') : null, model.code),
  ])
}

export interface CertificateResult {
  png: Buffer
  overflows: Overflow[]
}

export async function renderCertificate(model: CertificateModel): Promise<CertificateResult> {
  const [fonts, backgroundUri] = await Promise.all([loadCardFonts(), loadCardArt('certificate')])
  const [name, comment] = await Promise.all([
    fitSingleLine(model.name, { fontFamily: FONT_FAMILY_QUOTE, lineHeight: 1.2 }, NAME_SIZES, NAME_MAX_WIDTH, fonts.satoriFonts),
    fitSingleLine(model.comment, { fontFamily: FONT_FAMILY_BODY, lineHeight: 1.4 }, COMMENT_SIZES, COMMENT_MAX_WIDTH, fonts.satoriFonts),
  ])
  const tree = buildCertificateTree(model, {
    backgroundUri,
    qrUri: qrDataUri(model.url, 66, CERT_COLORS.deep, CERT_COLORS.card),
    nameSize: name.fontSize,
    commentSize: comment.fontSize,
  })
  const nodes: Parameters<typeof findOverflows>[0] = []
  const svg = await satori(tree as never, { width: CARD_WIDTH, height: CARD_HEIGHT, fonts: fonts.satoriFonts, onNodeDetected: (n) => nodes.push(n) })
  const png = await encodePng(await renderAsync(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: false } }))
  return { png, overflows: findOverflows(nodes, CARD_WIDTH, CARD_HEIGHT, name.fits && comment.fits, SAFE_EDGE) }
}
