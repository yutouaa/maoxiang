// 认定书（趣味测试的结果卡，1080×1440）：青绿山水底、泥金框、圆形肖像、四相牌、盖章落款。
// 圆窗与印戳的几何在 geometry.ts，浏览器端用 lib/card/compose.ts 把照片垫进同一个圆窗。
// 图里不含照片，也不含任何生日。
import satori from 'satori'
import { renderAsync } from '@resvg/resvg-js'
import { artDataUri } from '@/lib/quiz/art'
import { CARD_HEIGHT, CARD_WIDTH, CERT_STAMP, CERT_WINDOW } from './geometry'
import { FONT_FAMILY_BODY, FONT_FAMILY_TITLE, loadCardFonts } from './fonts'
import { fitSingleLine } from './measure'
import { qrDataUri } from './qr'
import { certificateScenery, portraitRing } from './scenery'
import { el, type El, type Style } from './template'
import { findOverflows, type Overflow } from './render'
import { loadTheme, silhouetteDataUri } from './theme'

export interface CertificateModel {
  species: string
  /** 已过滤过的宠物名 */
  name: string
  /** 版面上的固定文字，来自题库文件与物种的卡片配置 */
  brand: string
  heading: string
  leadBefore: string
  leadAfter: string
  seal: string
  /** 圆窗两侧的见证人题款：右、左 */
  witnesses: [string, string]
  scan: string
  serialLabel: string
  note: string
  title: string
  code: string
  tag: string | null
  /** 这一结果的插画（物种目录内的相对路径）；没有就画剪影 */
  art: string | null
  comment: string
  axes: { label: string; pole: string; count: number; total: number }[]
  serial: string
  /** 落款日期，汉字写法 */
  dateText: string
  /** 二维码内容：测试入口页 */
  url: string
}

/** 认定书配色：米黄纸、深青绿、泥金、朱砂只做印章。 */
export const CERT_COLORS = {
  cream: '#f6f0d9',
  teal: '#0b3a35',
  tealDeep: '#062a27',
  ink: '#33423d',
  gold: '#c9a44c',
  goldLight: '#f0d792',
  cinnabar: '#a8372a',
} as const

const GOLD_TEXT = 'linear-gradient(180deg, #c29a3f 0%, #8d6a1f 46%, #c7a14a 72%, #8a681e 100%)'
const NAME_SIZES = [56, 50, 44, 38, 34, 30]
const NAME_MAX_WIDTH = 520
const COMMENT_SIZES = [31, 29, 27, 25, 23]

const img = (src: string, width: number, height: number, style: Style = {}): El => ({ type: 'img', props: { src, width, height, style: { display: 'flex', ...style } } })
const abs = (style: Style, children?: unknown, key?: string): El => el({ position: 'absolute', ...style }, children, key)
const center: Style = { justifyContent: 'center', alignItems: 'center' }
const svgUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
const heavy: Style = { fontFamily: FONT_FAMILY_BODY, fontWeight: 900 }

/** satori 没有竖排：一字一个盒子往下摞，上下各一道金线。 */
function witness(chars: string, left: number): El {
  const rule = () => el({ width: 2, height: 52, backgroundColor: CERT_COLORS.gold })
  return abs({ left, top: 310, width: 44, height: 360, flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }, [
    rule(),
    el(
      { flexDirection: 'column', alignItems: 'center', marginTop: 14, marginBottom: 14, fontFamily: FONT_FAMILY_BODY, fontSize: 28, lineHeight: 1.45, color: CERT_COLORS.teal },
      [...chars].map((c) => el({ justifyContent: 'center', width: 44 }, c)),
    ),
    rule(),
  ], 'box:witness')
}

/** 压在圆窗右下的朱砂圆戳：标签大字，下面一行代号。 */
function stamp(model: CertificateModel): El {
  const { cx, cy, r } = CERT_STAMP
  const inner = (r - 8) * 2
  return abs(
    { left: cx - r, top: cy - r, width: r * 2, height: r * 2, borderRadius: r, backgroundColor: CERT_COLORS.cinnabar, ...center },
    el({ width: inner, height: inner, borderRadius: inner / 2, border: `2px solid ${CERT_COLORS.goldLight}`, flexDirection: 'column', transform: 'rotate(-10deg)', ...center }, [
      model.tag ? el({ ...heavy, fontSize: 52, lineHeight: 1.15, color: CERT_COLORS.cream }, model.tag.replace(/\s/g, '')) : null,
      el({ fontFamily: FONT_FAMILY_BODY, fontSize: model.tag ? 23 : 36, lineHeight: 1.3, color: CERT_COLORS.goldLight, letterSpacing: 4, paddingLeft: 4 }, model.code),
    ]),
    'box:stamp',
  )
}

/** 落款处的朱文方印：只有红框红字，垫一层米色底，盖在深色山影上也清楚。 */
function squareSeal(chars: string): El {
  return abs(
    { left: 836, top: 1262, width: 108, height: 108, borderRadius: 10, border: `5px solid ${CERT_COLORS.cinnabar}`, backgroundColor: CERT_COLORS.cream, flexWrap: 'wrap', alignContent: 'center', justifyContent: 'center', transform: 'rotate(-4deg)', fontFamily: FONT_FAMILY_TITLE, fontSize: 40, lineHeight: 1.08, color: CERT_COLORS.cinnabar },
    [...chars].slice(0, 4).map((c) => el({ width: 46, justifyContent: 'center' }, c)),
  )
}

/** 四相牌：每个维度一块金框立牌，胜出的一端竖写，下面是这一端得了几题。 */
function tablets(model: CertificateModel): El[] {
  const width = 128
  const gap = 48
  const left = (CARD_WIDTH - (model.axes.length * width + (model.axes.length - 1) * gap)) / 2
  return model.axes.map((a, i) =>
    abs(
      { left: left + i * (width + gap), top: 1064, width, height: 164, padding: 5, border: `2px solid ${CERT_COLORS.gold}`, backgroundColor: CERT_COLORS.tealDeep, boxShadow: '0 10px 24px rgba(4, 28, 26, 0.45)' },
      el({ flex: 1, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', border: `1px solid ${CERT_COLORS.gold}` }, [
        el({ fontSize: 19, lineHeight: 1.3, color: CERT_COLORS.gold, letterSpacing: 6, paddingLeft: 6 }, a.label),
        el({ width: 44, height: 1, marginTop: 4, backgroundColor: CERT_COLORS.gold }),
        el(
          { flexDirection: 'column', alignItems: 'center', marginTop: 5 },
          [...a.pole].map((c) => el({ ...heavy, fontSize: 36, lineHeight: 1.13, color: CERT_COLORS.cream }, c)),
        ),
        el(
          { marginTop: 9 },
          Array.from({ length: a.total }, (_, n) => el({ width: 11, height: 11, borderRadius: '50%', boxSizing: 'border-box', marginLeft: n ? 8 : 0, border: `1.5px solid ${CERT_COLORS.goldLight}`, backgroundColor: n < a.count ? CERT_COLORS.goldLight : 'transparent' })),
        ),
      ]),
      `box:axis${i}`,
    ),
  )
}

let scenery: Promise<string> | null = null

/** 底图不含任何可变内容，噪声滤镜出图要一两秒：每个进程只栅格化一次，之后直接贴位图。 */
function sceneryUri(): Promise<string> {
  scenery ??= renderAsync(certificateScenery(CARD_WIDTH, CARD_HEIGHT), { fitTo: { mode: 'original' }, font: { loadSystemFonts: false } })
    .then((r) => `data:image/png;base64,${r.asPng().toString('base64')}`)
    .catch((err: unknown) => {
      scenery = null
      throw err
    })
  return scenery
}

export function buildCertificateTree(model: CertificateModel, assets: { sceneryUri: string; portraitUri: string; portraitSize: number; qrUri: string; nameSize: number; commentSize: number }): El {
  const C = CERT_COLORS
  const W = CERT_WINDOW
  const inner = W.width - W.border * 2
  const ring = portraitRing(W.radius)
  return el({ width: CARD_WIDTH, height: CARD_HEIGHT, position: 'relative', backgroundColor: C.cream, color: C.teal, fontFamily: FONT_FAMILY_BODY }, [
    abs({ left: 0, top: 0 }, img(assets.sceneryUri, CARD_WIDTH, CARD_HEIGHT)),

    abs({ left: 240, top: 58, width: 600, height: 36, ...center }, [
      el({ width: 90, height: 2, backgroundColor: C.gold }),
      el({ marginLeft: 20, marginRight: 14, fontSize: 24, lineHeight: 1.3, color: '#8d6a1f', letterSpacing: 8 }, model.brand),
      el({ width: 90, height: 2, backgroundColor: C.gold }),
    ], 'box:brand'),
    abs(
      { left: 140, top: 95, width: 800, height: 100, ...center },
      el({ ...heavy, fontSize: 76, lineHeight: 1.3, letterSpacing: 18, paddingLeft: 18, color: 'transparent', backgroundImage: GOLD_TEXT, backgroundClip: 'text' }, model.heading),
      'box:heading',
    ),

    // 圆窗：浏览器合成时内圈挖空、下面垫照片
    abs({ left: W.x + W.width / 2 - ring.size / 2, top: W.y + W.height / 2 - ring.size / 2 }, img(svgUri(ring.svg), ring.size, ring.size)),
    abs(
      { left: W.x, top: W.y, width: W.width, height: W.height, boxSizing: 'border-box', border: `${W.border}px solid ${C.teal}`, borderRadius: W.radius, backgroundColor: C.teal, overflow: 'hidden', ...center },
      img(assets.portraitUri, assets.portraitSize, assets.portraitSize, assets.portraitSize >= inner ? { borderRadius: inner / 2 } : {}),
    ),
    witness(model.witnesses[0], 928),
    witness(model.witnesses[1], 108),
    stamp(model),

    abs(
      { left: 100, top: 784, width: 880, height: 74, ...center },
      [
        el({ fontSize: 30, lineHeight: 1.3, color: C.ink, letterSpacing: 6 }, model.leadBefore),
        el({ marginLeft: 22, marginRight: 22, fontFamily: FONT_FAMILY_TITLE, fontSize: assets.nameSize, lineHeight: 1.25, color: C.cinnabar }, model.name),
        el({ fontSize: 30, lineHeight: 1.3, color: C.ink }, model.leadAfter),
      ],
      'box:lead',
    ),
    abs({ left: 100, top: 860, width: 880, height: 138, ...center }, el({ ...heavy, fontSize: 112, lineHeight: 1.2, letterSpacing: 20, paddingLeft: 20, color: C.teal }, model.title), 'box:title'),
    abs({ left: 100, top: 998, width: 880, height: 46, ...center }, el({ fontSize: assets.commentSize, lineHeight: 1.4, color: C.ink }, model.comment), 'box:comment'),
    ...tablets(model),

    // 左下：二维码与编号；右下：落款日期与方印
    abs({ left: 132, top: 1262, width: 116, height: 116, backgroundColor: C.cream, border: `2px solid ${C.gold}`, ...center }, img(assets.qrUri, 104, 104)),
    abs({ left: 268, top: 1268, width: 260, height: 106, flexDirection: 'column', justifyContent: 'center', color: C.cream }, [
      el({ fontSize: 26, lineHeight: 1.3, color: C.goldLight }, model.scan),
      el({ marginTop: 6, fontSize: 19, lineHeight: 1.3 }, `${model.serialLabel} ${model.serial}`),
      el({ marginTop: 2, fontSize: 19, lineHeight: 1.3 }, model.note),
    ], 'box:footer'),
    abs({ left: 476, top: 1326, width: 350, height: 46, justifyContent: 'flex-end', alignItems: 'center' }, el({ fontSize: 27, lineHeight: 1.3, color: C.cream }, model.dateText), 'box:date'),
    squareSeal(model.seal),
  ])
}

export interface CertificateResult {
  png: Buffer
  overflows: Overflow[]
}

export async function renderCertificate(model: CertificateModel): Promise<CertificateResult> {
  const [fonts, { theme, silhouetteSvg }] = await Promise.all([loadCardFonts(), loadTheme(model.species)])
  const [background, name, comment] = await Promise.all([
    sceneryUri(),
    fitSingleLine(model.name, { fontFamily: FONT_FAMILY_TITLE, lineHeight: 1.25 }, NAME_SIZES, NAME_MAX_WIDTH, fonts.satoriFonts),
    fitSingleLine(model.comment, { fontFamily: FONT_FAMILY_BODY, lineHeight: 1.4 }, COMMENT_SIZES, 868, fonts.satoriFonts),
  ])
  const artUri = model.art ? artDataUri(model.species, model.art) : null
  const portrait = artUri
    ? { portraitUri: artUri, portraitSize: CERT_WINDOW.width - CERT_WINDOW.border * 2 }
    : { portraitUri: silhouetteDataUri(silhouetteSvg, theme.silhouette.groups[theme.silhouette.defaultGroup]), portraitSize: 360 }
  const tree = buildCertificateTree(model, {
    sceneryUri: background,
    ...portrait,
    qrUri: qrDataUri(model.url, 104, CERT_COLORS.tealDeep, CERT_COLORS.cream),
    nameSize: name.fontSize,
    commentSize: comment.fontSize,
  })
  const nodes: Parameters<typeof findOverflows>[0] = []
  const svg = await satori(tree as never, { width: CARD_WIDTH, height: CARD_HEIGHT, fonts: fonts.satoriFonts, onNodeDetected: (n) => nodes.push(n) })
  const png = (await renderAsync(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: false } })).asPng()
  return { png: Buffer.from(png), overflows: findOverflows(nodes, CARD_WIDTH, CARD_HEIGHT, name.fits && comment.fits) }
}
