// 品牌分享图：首页的 og:image，1200×630。品牌级的图，不属于任何物种：
// 不放剪影、物种名、生日、二维码；调色板是站点主题（见 BRAND_PALETTE），不读任何物种的 card.json。
// 版式只用 satori 支持的 Flexbox 子集，与 template.ts 共用 el / frame，所以画框、字体、安全区与结果卡同一套。
import crypto from 'node:crypto'
import satori from 'satori'
import { renderAsync } from '@resvg/resvg-js'
import { SITE_NAME, SITE_SLOGAN } from '@/components/site'
import { OG_HEIGHT, OG_WIDTH } from './geometry'
import { FONT_FAMILY_TITLE, loadCardFonts } from './fonts'
import { findOverflows, type Overflow } from './render'
import { el, frame, type El } from './template'
import type { CardTheme } from './types'

/** 改了版式、字号、配色任何一项都要加一：它是 ETag 的一部分。与 CARD_TEMPLATE_VERSION 各自独立，互不牵连。 */
export const BRAND_CARD_VERSION = '2'

/**
 * 站点主题的色值（app/globals.css 的 @theme）。品牌图不属于某个物种，所以不从物种的 card.json 取；
 * tests/card/brand.test.ts 会核对它与 globals.css 一致，主题改了这里没跟上，测试会失败。
 */
export const BRAND_PALETTE: Pick<CardTheme['palette'], 'ink' | 'ink2' | 'paper' | 'paperDim' | 'gold' | 'goldDim' | 'cinnabar'> = {
  ink: '#16110c',
  ink2: '#1e1712',
  paper: '#ece3d1',
  paperDim: '#a89a80',
  gold: '#c3a265',
  goldDim: '#7d6a43',
  cinnabar: '#b4402a',
}

/** 首页标题的金箔渐变（app/globals.css 的 .foil-text，去掉扫光那一层）：大字用它，比单色金更有质感 */
const FOIL = 'linear-gradient(100deg, #9c7e43 0%, #e4cd98 26%, #bf9d5f 52%, #ecdcae 76%, #a98748 100%)'

export interface BrandModel {
  /** 站名，已按字体能渲染的字符过滤 */
  name: string
  /** 口号按「 · 」拆成的分句，已过滤掉含缺字的分句 */
  clauses: string[]
  /** 朱砂印上的单字（取站名末字）；字体里没有这个字就是 null，不画印 */
  seal: string | null
}

export interface BrandSource {
  name: string
  slogan: string
}

const SITE: BrandSource = { name: SITE_NAME, slogan: SITE_SLOGAN }

/**
 * 从站点常量得到要画的文字。字体是子集：站名或口号以后改了，遇到字体里没有的字也不能画成豆腐块，
 * 所以逐字过滤——站名缺字就去掉那个字，口号缺字就整句去掉，印章缺字就不画印。站名一个字都留不下则抛错（没有品牌名的品牌图没有意义）。
 */
export function buildBrandModel(renderable: ReadonlySet<string>, source: BrandSource = SITE): BrandModel {
  const ok = (s: string) => [...s].every((ch) => renderable.has(ch))
  const name = [...source.name.trim()].filter((ch) => renderable.has(ch)).join('')
  if (name === '') throw new Error('字体里没有品牌名用到的任何一个字')
  const clauses = source.slogan
    .split(' · ')
    .map((c) => c.trim())
    .filter((c) => c !== '' && ok(c))
  const last = [...source.name.trim()].at(-1) ?? ''
  return { name, clauses, seal: last !== '' && renderable.has(last) ? last : null }
}

/** 内容指纹：版本 + 调色板 + 模型。ETag 用它，所以不必渲染就能回 304。 */
export function brandFingerprint(model: BrandModel): string {
  return crypto.createHash('sha256').update(JSON.stringify([BRAND_CARD_VERSION, BRAND_PALETTE, FOIL, model])).digest('hex').slice(0, 32)
}

const TITLE_SIZE = 232
const TITLE_SPACING = 44
/** 「毛」「相」两字的左右侧距不对称，实测字形整体偏左约 6px，再右移这么多（padding 是对称地推，所以乘二） */
const TITLE_NUDGE = 6
const SLOGAN_SIZE = 36
const SLOGAN_SPACING = 12
/** 主体比画布正中略偏上：下方右角还有一枚印，视觉重心才居中 */
const LIFT = 24

/** 朱砂印：单字、内描一圈宣纸色细边，与结果卡上的命格印同一语汇 */
function seal(char: string, box: number, glyph: number, style: Record<string, string | number>): El {
  const { cinnabar, paper } = BRAND_PALETTE
  return el(
    { width: box, height: box, boxSizing: 'border-box', background: cinnabar, borderRadius: 6, padding: 7, ...style },
    el({ flex: 1, border: `3px solid ${paper}`, alignItems: 'center', justifyContent: 'center', fontFamily: FONT_FAMILY_TITLE, fontSize: glyph, lineHeight: 1, color: paper }, char),
  )
}

/** 标题与口号之间的一道细金线 */
function rule(): El {
  return el({ width: 480, height: 1, background: BRAND_PALETTE.goldDim })
}

export function buildBrandTree(model: BrandModel): El {
  const { ink, ink2, paper, gold } = BRAND_PALETTE
  return el(
    {
      width: OG_WIDTH,
      height: OG_HEIGHT,
      position: 'relative',
      backgroundColor: ink,
      backgroundImage: `radial-gradient(circle at 50% 44%, ${ink2} 0%, ${ink} 72%)`,
      color: paper,
    },
    [
      ...frame({ palette: BRAND_PALETTE }, OG_WIDTH, OG_HEIGHT, 20),
      // 主体居中。字距在每个字后面都留空，末字后的空白会让整行偏左，左内边距补回同样的量
      el({ position: 'absolute', left: 0, top: 0, width: OG_WIDTH, height: OG_HEIGHT - LIFT, flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }, [
        el(
          { paddingLeft: TITLE_SPACING + TITLE_NUDGE * 2, fontFamily: FONT_FAMILY_TITLE, fontSize: TITLE_SIZE, lineHeight: 1.1, letterSpacing: TITLE_SPACING, color: 'transparent', backgroundImage: FOIL, backgroundClip: 'text' },
          model.name,
        ),
        el({ marginTop: 22 }, rule()),
        model.clauses.length > 0
          ? el(
              { marginTop: 34, paddingLeft: SLOGAN_SPACING, fontFamily: FONT_FAMILY_TITLE, fontSize: SLOGAN_SIZE, lineHeight: 1.3, letterSpacing: SLOGAN_SPACING, color: gold },
              model.clauses.map((c, i) => el({ marginLeft: i === 0 ? 0 : 44 }, c)),
            )
          : null,
      ].filter(Boolean)),
      model.seal ? seal(model.seal, 76, 44, { position: 'absolute', right: 76, bottom: 76 }) : null,
    ].filter(Boolean),
  )
}

export interface BrandRender {
  png: Buffer
  width: number
  height: number
  /** 溢出检测结果；正常为空数组 */
  overflows: Overflow[]
}

const SAFE = 44 // 与结果卡的 OG 图同一条安全线

/** 渲染品牌图。用异步的 renderAsync：同步 render() 会堵住事件循环。 */
export async function renderBrandCard(model: BrandModel): Promise<BrandRender> {
  const fonts = await loadCardFonts()
  const nodes: Parameters<typeof findOverflows>[0] = []
  const svg = await satori(buildBrandTree(model) as never, { width: OG_WIDTH, height: OG_HEIGHT, fonts: fonts.satoriFonts, onNodeDetected: (n) => nodes.push(n) })
  const png = (await renderAsync(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: false } })).asPng()
  return { png: Buffer.from(png), width: OG_WIDTH, height: OG_HEIGHT, overflows: findOverflows(nodes, OG_WIDTH, OG_HEIGHT, true, SAFE) }
}
