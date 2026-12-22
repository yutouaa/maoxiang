// 猫格认定书（趣味测试的结果卡，1080×1440）。沿用分享卡的主题、字体与照片窗口几何，
// 所以浏览器端可以直接用 lib/card/compose.ts 把照片垫进同一个窗口。图里不含照片，也不含任何生日。
import satori from 'satori'
import { renderAsync } from '@resvg/resvg-js'
import { CARD_HEIGHT, CARD_WIDTH, PHOTO_WINDOW, QR_SIZE, REGIONS } from './geometry'
import { FONT_FAMILY_BODY, FONT_FAMILY_TITLE, loadCardFonts } from './fonts'
import { fitSingleLine } from './measure'
import { qrDataUri } from './qr'
import { el, frame, type El, type Style } from './template'
import { findOverflows, type Overflow } from './render'
import { loadTheme, silhouetteDataUri } from './theme'
import type { CardTheme } from './types'

export interface CertificateModel {
  species: string
  /** 已过滤过的宠物名 */
  name: string
  /** 版面上的固定文字，来自题库文件 */
  heading: string
  lead: string
  seal: string
  scan: string
  serialLabel: string
  note: string
  title: string
  code: string
  tag: string | null
  comment: string
  bars: { left: string; right: string; counts: [number, number] }[]
  serial: string
  date: string
  /** 二维码内容：测试入口页 */
  url: string
}

const text = (style: Style, s: string, key?: string): El => el(style, s, key)

const NAME_SIZES = [44, 40, 36, 32, 28]
const TITLE_REGION = { left: 100, top: 918, width: 880, height: 112 }

export function buildCertificateTree(model: CertificateModel, theme: CardTheme, assets: { silhouetteUri: string; qrUri: string; leadSize: number }): El {
  const { palette, brand } = theme
  const W = PHOTO_WINDOW
  const abs = (style: Style, children: unknown, key?: string) => el({ position: 'absolute', ...style }, children, key)
  const center: Style = { justifyContent: 'center', alignItems: 'center' }

  const sealChars = [...model.seal].slice(0, 4)
  const seal = abs(
    { right: 100, top: 92, width: 116, height: 116, background: palette.cinnabar, borderRadius: 6, padding: 8 },
    el(
      { flex: 1, border: `3px solid ${palette.paper}`, flexWrap: 'wrap', alignContent: 'center', justifyContent: 'center', fontFamily: FONT_FAMILY_TITLE, fontSize: 42, color: palette.paper, lineHeight: 1.05 },
      sealChars.map((c) => el({ width: 44, justifyContent: 'center' }, c)),
    ),
  )

  const bars = model.bars.map((bar, i) => {
    const total = bar.counts[0] + bar.counts[1]
    const leftWins = bar.counts[0] > bar.counts[1]
    const cells = Array.from({ length: total }, (_, n) =>
      el({ width: Math.floor(330 / total) - 6, height: 16, marginLeft: 6, borderRadius: 3, background: (leftWins ? n < bar.counts[0] : n >= bar.counts[0]) ? palette.gold : palette.ink2, border: `1px solid ${palette.goldDim}`, boxSizing: 'border-box' }, null),
    )
    return abs({ left: 100, top: 1100 + i * 40, width: 660, height: 34, alignItems: 'center' }, [
      text({ width: 150, justifyContent: 'flex-end', fontSize: 24, lineHeight: 1.3, color: leftWins ? palette.gold : palette.paperDim }, `${bar.left} ${bar.counts[0]}`),
      el({ width: 336, marginLeft: 12, marginRight: 12 }, cells),
      text({ width: 150, fontSize: 24, lineHeight: 1.3, color: leftWins ? palette.paperDim : palette.gold }, `${bar.counts[1]} ${bar.right}`),
    ])
  })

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
      abs({ left: 100, top: 92, flexDirection: 'column' }, [
        text({ fontFamily: FONT_FAMILY_TITLE, fontSize: 60, lineHeight: 1.15, color: palette.gold, letterSpacing: 10 }, model.heading),
        text({ marginTop: 8, fontSize: 24, lineHeight: 1.3, color: palette.paperDim, letterSpacing: 4 }, brand.name),
      ]),
      seal,
      // 照片窗口：位置与分享卡一致，浏览器合成时把照片垫在这里
      abs(
        { left: W.x, top: W.y, width: W.width, height: W.height, boxSizing: 'border-box', border: `${W.border}px solid ${palette.gold}`, borderRadius: W.radius, backgroundColor: palette.ink2, overflow: 'hidden', ...center },
        { type: 'img', props: { src: assets.silhouetteUri, width: 380, height: 418, style: { display: 'flex' } } },
      ),
      abs({ left: 100, top: 860, width: 880, height: 60, ...center }, text({ fontSize: assets.leadSize, lineHeight: 1.3, color: palette.paper, letterSpacing: 4 }, model.lead), 'box:lead'),
      abs({ ...TITLE_REGION, ...center }, text({ fontFamily: FONT_FAMILY_TITLE, fontSize: 88, lineHeight: 1.2, color: palette.gold, letterSpacing: 12 }, model.title), 'box:title'),
      abs({ left: 100, top: 1032, width: 880, height: 46, ...center }, text({ fontSize: 30, lineHeight: 1.4, color: palette.paperDim, letterSpacing: 6 }, model.tag ? `${model.code} · ${model.tag}` : model.code), 'box:code'),
      ...bars,
      abs({ left: 100, top: 1272, width: 700, height: 72, alignItems: 'center' }, text({ fontSize: 26, lineHeight: 1.35, color: palette.paper }, model.comment), 'box:comment'),
      abs({ ...REGIONS.qr, top: 1130, flexDirection: 'column' }, { type: 'img', props: { src: assets.qrUri, width: QR_SIZE, height: QR_SIZE, style: { display: 'flex' } } }),
      abs({ left: REGIONS.qr.left - 20, top: 1130 + QR_SIZE + 8, width: QR_SIZE + 40, justifyContent: 'center' }, text({ fontSize: 18, lineHeight: 1.3, color: palette.paperDim }, model.scan)),
      abs({ ...REGIONS.footer, ...center }, text({ fontSize: 20, lineHeight: 1.3, color: palette.paperDim, letterSpacing: 2 }, `${model.serialLabel} ${model.serial} · ${model.date} · ${model.note}`)),
    ],
  )
}

export interface CertificateResult {
  png: Buffer
  overflows: Overflow[]
}

export async function renderCertificate(model: CertificateModel): Promise<CertificateResult> {
  const [fonts, { theme, silhouetteSvg }] = await Promise.all([loadCardFonts(), loadTheme(model.species)])
  const lead = await fitSingleLine(model.lead, { fontFamily: FONT_FAMILY_BODY, lineHeight: 1.3, letterSpacing: 4 }, NAME_SIZES, 868, fonts.satoriFonts)
  const group = theme.silhouette.groups[theme.silhouette.defaultGroup]
  const tree = buildCertificateTree(model, theme, {
    silhouetteUri: silhouetteDataUri(silhouetteSvg, group),
    qrUri: qrDataUri(model.url, QR_SIZE, theme.palette.ink, theme.palette.paper),
    leadSize: lead.fontSize,
  })
  const nodes: Parameters<typeof findOverflows>[0] = []
  const svg = await satori(tree as never, { width: CARD_WIDTH, height: CARD_HEIGHT, fonts: fonts.satoriFonts, onNodeDetected: (n) => nodes.push(n) })
  const png = (await renderAsync(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: false } })).asPng()
  return { png: Buffer.from(png), overflows: findOverflows(nodes, CARD_WIDTH, CARD_HEIGHT, lead.fits) }
}
