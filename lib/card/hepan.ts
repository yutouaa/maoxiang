// 合盘图与座次图（1080×1440）：花卷、页眉、大标题、红绫底板上的结论。照片的位置留空，
// 浏览器里羽化后贴上去（lib/card/compose.ts），摆法见 geometry.ts 的 HEPAN_SCENE。图里不含照片，也不含任何生日。
import satori from 'satori'
import { renderAsync } from '@resvg/resvg-js'
import { loadCardArt } from './art'
import { brandMark, CERT_COLORS, cardFooter, cardHeading, sealStamp, TITLE_TEXT } from './cert'
import { avatarCenters, CARD_HEIGHT, CARD_WIDTH, HEPAN_SCENE } from './geometry'
import { FONT_FAMILY_BODY, FONT_FAMILY_QUOTE, loadCardFonts, type CardFonts } from './fonts'
import { fitSingleLine } from './measure'
import { qrDataUri } from './qr'
import { findOverflows, type Overflow } from './render'
import { el, type El, type Style } from './template'

interface Shared {
  brand: string
  heading: string
  scan: string
  note: string
  dateText: string
  /** 二维码内容：合盘入口页 */
  url: string
}

export interface PairModel extends Shared {
  kind: 'pair'
  names: [string, string]
  and: string
  /** 印上的大字（冲、合…）和下面的两个地支 */
  mark: string
  markNote: string
  title: string
  comment: string
  cells: { label: string; value: string }[]
}

export interface SeatsModel extends Shared {
  kind: 'seats'
  stampTop: string
  top: { name: string; title: string }
  /** 当家以外的几位，按名次 */
  others: { name: string; title: string }[]
}

export type HepanModel = PairModel | SeatsModel

const C = CERT_COLORS
const SAFE_EDGE = 14
const abs = (style: Style, children?: unknown, key?: string): El => el({ position: 'absolute', ...style }, children, key)
const center: Style = { justifyContent: 'center', alignItems: 'center' }
const heavy: Style = { fontFamily: FONT_FAMILY_BODY, fontWeight: 900 }
const gold: Style = { color: 'transparent', backgroundImage: TITLE_TEXT, backgroundClip: 'text' }
const alpha = (hex: string, a: number) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')},${a})`
const rule = (top: number) => abs({ left: 80, top, width: 920, height: 1, backgroundColor: alpha(C.gilt, 0.6) })

/** 放不下的长名字截短加省略号。 */
export const shorten = (name: string, max: number) => ([...name].length > max ? `${[...name].slice(0, max - 1).join('')}…` : name)

async function fit(text: string, family: string, sizes: readonly number[], maxWidth: number, fonts: CardFonts) {
  return (await fitSingleLine(text, { fontFamily: family, lineHeight: 1.3 }, sizes, maxWidth, fonts.satoriFonts)).fontSize
}

async function pairBody(model: PairModel, fonts: CardFonts): Promise<El[]> {
  const [first, second] = await Promise.all(model.names.map((n) => fit(n, FONT_FAMILY_QUOTE, [46, 40, 34, 30, 26], 380, fonts)))
  const comment = await fit(model.comment, FONT_FAMILY_BODY, [28, 26, 24, 22], 920, fonts)
  const width = 920 / model.cells.length
  const values = await Promise.all(model.cells.map((c) => fit(c.value, FONT_FAMILY_BODY, [32, 28, 24, 20], width - 130, fonts)))
  const name = (text: string, size: number) => el({ marginLeft: 16, marginRight: 16, fontFamily: FONT_FAMILY_QUOTE, fontSize: size, lineHeight: 1.2, color: C.cream }, text)
  return [
    sealStamp(HEPAN_SCENE.pair.stamp, model.mark, model.markNote),
    abs({ left: 80, top: 1060, width: 920, height: 50, ...center }, [name(model.names[0], first), el({ fontSize: 30, lineHeight: 1.3, color: alpha(C.cream, 0.78) }, model.and), name(model.names[1], second)], 'box:lead'),
    abs({ left: 40, top: 1112, width: 1000, height: 118, ...center }, el({ ...heavy, fontSize: 100, lineHeight: 1.15, letterSpacing: 12, paddingLeft: 12, ...gold }, model.title), 'box:title'),
    abs({ left: 80, top: 1228, width: 920, height: 40, ...center }, el({ fontSize: comment, lineHeight: 1.4, color: alpha(C.cream, 0.86) }, model.comment), 'box:comment'),
    rule(1282),
    abs(
      { left: 80, top: 1290, width: 920, height: 48 },
      model.cells.map((c, i) =>
        el({ width, ...center, borderLeft: `1px solid ${i ? alpha(C.gilt, 0.45) : 'rgba(0,0,0,0)'}` }, [
          el({ marginRight: 14, paddingTop: 5, fontSize: 22, lineHeight: 1.3, color: alpha(C.cream, 0.66) }, c.label),
          el({ ...heavy, fontSize: values[i], lineHeight: 1.3, color: C.cream }, c.value),
        ]),
      ),
      'box:axes',
    ),
    rule(1345),
  ]
}

async function seatsBody(model: SeatsModel, fonts: CardFonts): Promise<El[]> {
  const { panelTop, stamp, avatar } = HEPAN_SCENE.seats
  const topSize = await fit(model.top.name, FONT_FAMILY_QUOTE, [52, 46, 40, 34], 480, fonts)
  const slot = avatar.width / model.others.length
  const names = await Promise.all(model.others.map((o) => fit(shorten(o.name, 8), FONT_FAMILY_QUOTE, [40, 34, 28, 24, 20], slot - 16, fonts)))
  return [
    sealStamp(stamp, model.stampTop, shorten(model.top.name, 5)),
    abs({ left: 80, top: panelTop + 62, width: 920, height: 100, ...center }, [
      el({ marginRight: 24, fontFamily: FONT_FAMILY_QUOTE, fontSize: topSize, lineHeight: 1.2, color: C.cream }, model.top.name),
      el({ ...heavy, fontSize: 72, lineHeight: 1.2, letterSpacing: 8, ...gold }, model.top.title),
    ], 'box:lead'),
    rule(panelTop + 182),
    ...avatarCenters(model.others.length).flatMap(({ cx, cy }, i) => [
      abs({ left: cx - avatar.size / 2, top: cy - avatar.size / 2, width: avatar.size, height: avatar.size, borderRadius: avatar.size / 2, border: `3px solid ${C.gilt}` }),
      abs({ left: cx - slot / 2, top: cy + avatar.size / 2 + 14, width: slot, flexDirection: 'column', alignItems: 'center' }, [
        el({ fontFamily: FONT_FAMILY_QUOTE, fontSize: names[i], lineHeight: 1.2, color: C.cream }, shorten(model.others[i].name, 8)),
        el({ ...heavy, marginTop: 6, fontSize: 38, lineHeight: 1.3, letterSpacing: 4, ...gold }, model.others[i].title),
      ]),
    ]),
    rule(1345),
  ]
}

export async function renderHepan(model: HepanModel): Promise<{ png: Buffer; overflows: Overflow[] }> {
  const [fonts, background] = await Promise.all([loadCardFonts(), loadCardArt(model.kind === 'pair' ? 'certificate' : 'seats')])
  const body = model.kind === 'pair' ? await pairBody(model, fonts) : await seatsBody(model, fonts)
  const tree = el({ width: CARD_WIDTH, height: CARD_HEIGHT, position: 'relative', backgroundColor: C.page, color: C.ink, fontFamily: FONT_FAMILY_BODY }, [
    abs({ left: 0, top: 0 }, { type: 'img', props: { src: background, width: CARD_WIDTH, height: CARD_HEIGHT, style: { display: 'flex' } } }),
    brandMark(model.brand),
    cardHeading(model.heading),
    ...body,
    ...cardFooter({ qrUri: qrDataUri(model.url, 66, C.deep, C.card), scan: model.scan, note: model.note, dateText: model.dateText }),
  ])
  const nodes: Parameters<typeof findOverflows>[0] = []
  const svg = await satori(tree as never, { width: CARD_WIDTH, height: CARD_HEIGHT, fonts: fonts.satoriFonts, onNodeDetected: (n) => nodes.push(n) })
  const png = (await renderAsync(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: false } })).asPng()
  return { png: Buffer.from(png), overflows: findOverflows(nodes, CARD_WIDTH, CARD_HEIGHT, true, SAFE_EDGE) }
}
