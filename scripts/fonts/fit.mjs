// 把一套 TrueType 字体的字调到网页要的大小和位置：统一成每 em 1000 单位，按 scale 放大，再按 dx、dy 挪正，字宽统一成 advance。
// 两款小楷的字面只占字框六成，直接用会比楷体正文小一大圈；用 CSS 的 size-adjust 能放大，但字宽跟着变大、上下位置调不了，老一点的 Safari 也不认。
import { Font } from 'fonteditor-core'

export const UPM = 1000

/** 二次曲线化成折线：每段曲线取几个点。off-curve 连着两个时，中间隐含一个 on-curve */
function flatten(contour) {
  const n = contour.length
  const out = []
  for (let i = 0; i < n; i++) {
    const c = contour[i]
    if (c.onCurve) {
      out.push({ x: c.x, y: c.y })
      continue
    }
    const [a, b] = [contour[(i + n - 1) % n], contour[(i + 1) % n]]
    const from = a.onCurve ? a : { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }
    const to = b.onCurve ? b : { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 }
    for (const t of [0.25, 0.5, 0.75]) out.push({ x: (1 - t) ** 2 * from.x + 2 * t * (1 - t) * c.x + t * t * to.x, y: (1 - t) ** 2 * from.y + 2 * t * (1 - t) * c.y + t * t * to.y })
    if (!b.onCurve) out.push(to)
  }
  return out
}

/** 道格拉斯-普克：去掉离折线不到 tolerance 的点。闭合轮廓从离起点最远的点切成两半分别做 */
function simplify(pts, tolerance) {
  if (pts.length < 5) return pts
  const far = pts.reduce((best, p, i) => (Math.hypot(p.x - pts[0].x, p.y - pts[0].y) > Math.hypot(pts[best].x - pts[0].x, pts[best].y - pts[0].y) ? i : best), 0)
  const half = (line) => {
    const keep = new Set([0, line.length - 1])
    const stack = [[0, line.length - 1]]
    while (stack.length) {
      const [i, j] = stack.pop()
      const [a, b] = [line[i], line[j]]
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
      let [worst, at] = [tolerance, -1]
      for (let k = i + 1; k < j; k++) {
        const d = Math.abs((b.x - a.x) * (a.y - line[k].y) - (a.x - line[k].x) * (b.y - a.y)) / len
        if (d > worst) [worst, at] = [d, k]
      }
      if (at > 0) {
        keep.add(at)
        stack.push([i, at], [at, j])
      }
    }
    return line.filter((_, i) => keep.has(i))
  }
  return [...half(pts.slice(0, far + 1)).slice(0, -1), ...half([...pts.slice(far), pts[0]]).slice(0, -1)]
}

/**
 * @param {Buffer} ttf 裸 TrueType（先裁过子集）
 * @param {{ scale: number, dx?: number, dy?: number, advance?: number, tolerance?: number }} fit 单位都是 em：dx、dy 是放大之后再挪的距离；
 *   tolerance 是精简轮廓的容差（千分之一 em），不写就不精简
 * @returns {Buffer} 只留字形与 cmap，排版特性（GSUB、GPOS）不保留
 */
export function fitTrueType(ttf, { scale, dx = 0, dy = 0, advance = 1, tolerance = 0 }) {
  const font = Font.create(ttf, { type: 'ttf', compound2simple: true })
  const data = font.get()
  const k = (scale * UPM) / data.head.unitsPerEm
  const [tx, ty] = [dx * UPM, dy * UPM]
  for (const g of data.glyf) {
    if (tolerance && g.contours) g.contours = g.contours.map((c) => simplify(flatten(c), tolerance / k).map((p) => ({ ...p, onCurve: true })))
    const points = (g.contours ?? []).flat()
    for (const p of points) {
      p.x = Math.round(p.x * k + tx)
      p.y = Math.round(p.y * k + ty)
    }
    const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)]
    g.xMin = points.length ? Math.min(...xs) : 0
    g.xMax = points.length ? Math.max(...xs) : 0
    g.yMin = points.length ? Math.min(...ys) : 0
    g.yMax = points.length ? Math.max(...ys) : 0
    g.leftSideBearing = g.xMin
    g.advanceWidth = Math.round(advance * UPM)
  }
  data.head.unitsPerEm = UPM
  // 上下高度加起来正好一个 em：竖排时没有 vmtx，浏览器拿它当每个字的高度
  Object.assign(data.hhea, { ascent: 880, descent: -120, lineGap: 0 })
  Object.assign(data['OS/2'], { sTypoAscender: 880, sTypoDescender: -120, sTypoLineGap: 0, usWinAscent: 880, usWinDescent: 120 })
  font.set(data)
  return font.write({ type: 'ttf', toBuffer: true })
}
