// 文字度量与自适应字号。satori 没有「自动缩字号」，所以出图前先用 satori 自己量一遍：
// 同一套字体、同一套排版引擎，量出来的就是画出来的，比自己算字宽可靠（含标点挤压、回退字体）。
import satori from 'satori'
import type { SatoriFont } from './fonts'

export interface TextStyle {
  fontFamily: string
  fontSize: number
  lineHeight: number // 倍数
  letterSpacing?: number
}

export interface Measured {
  width: number
  height: number
}

function textNode(text: string, style: TextStyle, width: number | null) {
  return {
    type: 'div',
    props: {
      style: { display: 'flex', alignItems: 'flex-start', width: 4000, height: 2000 },
      children: {
        type: 'div',
        props: {
          style: {
            display: 'flex',
            ...(width ? { width } : {}),
            fontFamily: style.fontFamily,
            fontSize: style.fontSize,
            lineHeight: style.lineHeight,
            letterSpacing: style.letterSpacing ?? 0,
            whiteSpace: width ? 'normal' : 'nowrap',
            ...(width ? { textWrap: 'balance' } : {}),
          },
          children: text,
        },
      },
    },
  }
}

/** 量文字块的尺寸。width 为 null 时量单行自然宽度；给定宽度时量折行后的高度。 */
export async function measureText(text: string, style: TextStyle, fonts: SatoriFont[], width: number | null): Promise<Measured> {
  let box: Measured | null = null
  await satori(textNode(text, style, width) as never, {
    width: 4000,
    height: 2000,
    fonts,
    onNodeDetected: (n) => {
      if (n.textContent === text && !box) box = { width: n.width, height: n.height }
    },
  })
  if (!box) throw new Error('度量文字失败：没有拿到文字节点')
  return box
}

/** 单行文字：从大到小找第一个放得进 maxWidth 的字号；最小字号还放不下就返回最小字号（调用方再决定截断或忽略）。 */
export async function fitSingleLine(
  text: string,
  base: Omit<TextStyle, 'fontSize'>,
  sizes: readonly number[],
  maxWidth: number,
  fonts: SatoriFont[],
): Promise<{ fontSize: number; fits: boolean }> {
  for (const fontSize of sizes) {
    const m = await measureText(text, { ...base, fontSize }, fonts, null)
    // letterSpacing 会在末尾多留一格，居中时视觉上偏左，扣掉
    if (m.width - (base.letterSpacing ?? 0) <= maxWidth) return { fontSize, fits: true }
  }
  return { fontSize: sizes[sizes.length - 1], fits: false }
}

/** 多行文字块：从大到小找第一个折行后高度 ≤ maxHeight 的字号。 */
export async function fitBlock(
  text: string,
  base: Omit<TextStyle, 'fontSize'>,
  sizes: readonly number[],
  width: number,
  maxHeight: number,
  fonts: SatoriFont[],
): Promise<{ fontSize: number; height: number; fits: boolean }> {
  let last = { fontSize: sizes[sizes.length - 1], height: Infinity }
  for (const fontSize of sizes) {
    const m = await measureText(text, { ...base, fontSize }, fonts, width)
    last = { fontSize, height: m.height }
    if (m.height <= maxHeight) return { fontSize, height: m.height, fits: true }
  }
  return { ...last, fits: false }
}
