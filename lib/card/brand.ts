// 品牌分享图：首页的 og:image，1200×630。品牌级的图，不属于任何物种：
// 不放剪影、物种名、生日、二维码；调色板是站点主题（见 BRAND_PALETTE），不读任何物种的 card.json。
// 画是首页首屏那一段花卉草虫，字排在左边的空绢上。版式只用 satori 支持的 Flexbox 子集。
import crypto from 'node:crypto'
import satori from 'satori'
import { renderAsync } from '@resvg/resvg-js'
import { SITE_NAME, SITE_SLOGAN } from '@/components/site'
import { loadCardArt } from './art'
import { OG_HEIGHT, OG_WIDTH } from './geometry'
import { FONT_FAMILY_TITLE, loadCardFonts } from './fonts'
import { findOverflows, type Overflow } from './render'
import { el, type El } from './template'

/** 改了版式、字号、配色任何一项都要加一：它是 ETag 的一部分。与 CARD_TEMPLATE_VERSION 各自独立，互不牵连。 */
export const BRAND_CARD_VERSION = '3'

/**
 * 站点主题的色值（app/theme.css 的 @theme）。品牌图不属于某个物种，所以不从物种的 card.json 取；
 * tests/card/brand.test.ts 会核对它与 theme.css 一致，主题改了这里没跟上，测试会失败。
 */
export const BRAND_PALETTE = {
  ink: '#f7eee9',
  paper: '#3b171c',
  gilt: '#c39a4e',
  cinnabar: '#a3212f',
  sealInk: '#fff1e2',
} as const

/** 首页站名大字的渐变（app/theme.css 的 --foil） */
const FOIL = 'linear-gradient(172deg, #b32c3b 0%, #8a1a29 46%, #6a101d 100%)'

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

/** 字排在画卷左边那片空绢上，花在右边：文字块的宽度到花枝为止 */
const TEXT_LEFT = 96
const TEXT_WIDTH = 620
const TITLE_SIZE = 224
const TITLE_SPACING = 30
const SLOGAN_SIZE = 38
const SLOGAN_SPACING = 8
const SEAL_SIZE = 64

/** 朱砂印：单字、内描一圈细边，与页头的印同一枚；落在口号后面，像题款后的钤印 */
function seal(char: string): El {
  const { cinnabar, sealInk } = BRAND_PALETTE
  return el(
    { width: SEAL_SIZE, height: SEAL_SIZE, boxSizing: 'border-box', background: cinnabar, borderRadius: 5, padding: 6 },
    el({ flex: 1, border: `2px solid ${sealInk}`, alignItems: 'center', justifyContent: 'center', fontFamily: FONT_FAMILY_TITLE, fontSize: 38, lineHeight: 1, color: sealInk }, char),
  )
}

export function buildBrandTree(model: BrandModel, backdropUri: string): El {
  const { ink, paper, gilt } = BRAND_PALETTE
  return el({ width: OG_WIDTH, height: OG_HEIGHT, position: 'relative', backgroundColor: ink, color: paper }, [
    { type: 'img', props: { src: backdropUri, width: OG_WIDTH, height: OG_HEIGHT, style: { display: 'flex', position: 'absolute', left: 0, top: 0 } } },
    el({ position: 'absolute', left: TEXT_LEFT, top: 96, width: TEXT_WIDTH, height: 440, flexDirection: 'column' }, [
      el({ fontFamily: FONT_FAMILY_TITLE, fontSize: TITLE_SIZE, lineHeight: 1.12, letterSpacing: TITLE_SPACING, color: 'transparent', backgroundImage: FOIL, backgroundClip: 'text' }, model.name),
      el({ marginTop: 18, marginLeft: 10, width: 480, height: 1, backgroundColor: gilt }),
      el(
        { marginTop: 26, marginLeft: 10, alignItems: 'center' },
        [
          model.clauses.length > 0
            ? el(
                { flexDirection: 'column', fontFamily: FONT_FAMILY_TITLE, fontSize: SLOGAN_SIZE, lineHeight: 1.5, letterSpacing: SLOGAN_SPACING, marginRight: 40 },
                model.clauses.map((c) => el({}, c)),
              )
            : null,
          model.seal ? seal(model.seal) : null,
        ].filter(Boolean),
      ),
    ]),
  ])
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
  const [fonts, backdrop] = await Promise.all([loadCardFonts(), loadCardArt('brand')])
  const nodes: Parameters<typeof findOverflows>[0] = []
  const svg = await satori(buildBrandTree(model, backdrop) as never, { width: OG_WIDTH, height: OG_HEIGHT, fonts: fonts.satoriFonts, onNodeDetected: (n) => nodes.push(n) })
  const png = (await renderAsync(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: false } })).asPng()
  return { png: Buffer.from(png), width: OG_WIDTH, height: OG_HEIGHT, overflows: findOverflows(nodes, OG_WIDTH, OG_HEIGHT, true, SAFE) }
}
