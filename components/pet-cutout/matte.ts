// 抠图的纯计算部分：蒙版后处理与好坏判断。不碰 DOM，可在 node 里直接测。

/** 模型的输入边长（u2netp）。 */
export const MODEL_SIZE = 320

const MEAN = [0.485, 0.456, 0.406]
const STD = [0.229, 0.224, 0.225]

/** RGBA 像素（已缩到 320×320）→ 模型输入 [3, 320, 320]。 */
export function toTensor(rgba: Uint8ClampedArray): Float32Array {
  const n = rgba.length / 4
  let max = 1
  for (let i = 0; i < rgba.length; i += 4) max = Math.max(max, rgba[i], rgba[i + 1], rgba[i + 2])
  const out = new Float32Array(3 * n)
  for (let p = 0; p < n; p++) for (let c = 0; c < 3; c++) out[c * n + p] = (rgba[p * 4 + c] / max - MEAN[c]) / STD[c]
  return out
}

/** 模型输出拉到 0..1。全图一个值（什么都没认出来）就当全是背景。 */
export function normalize(mask: Float32Array): Float32Array {
  let lo = Infinity
  let hi = -Infinity
  for (const v of mask) {
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  const out = new Float32Array(mask.length)
  if (!(hi - lo > 1e-3)) return out
  for (let i = 0; i < mask.length; i++) out[i] = (mask[i] - lo) / (hi - lo)
  return out
}

/** 双线性放缩。 */
export function resize(src: Float32Array, sw: number, sh: number, dw: number, dh: number): Float32Array {
  const out = new Float32Array(dw * dh)
  for (let y = 0; y < dh; y++) {
    const fy = Math.min(Math.max(((y + 0.5) * sh) / dh - 0.5, 0), sh - 1)
    const y0 = Math.floor(fy)
    const y1 = Math.min(y0 + 1, sh - 1)
    const wy = fy - y0
    for (let x = 0; x < dw; x++) {
      const fx = Math.min(Math.max(((x + 0.5) * sw) / dw - 0.5, 0), sw - 1)
      const x0 = Math.floor(fx)
      const x1 = Math.min(x0 + 1, sw - 1)
      const wx = fx - x0
      const top = src[y0 * sw + x0] * (1 - wx) + src[y0 * sw + x1] * wx
      const bottom = src[y1 * sw + x0] * (1 - wx) + src[y1 * sw + x1] * wx
      out[y * dw + x] = top * (1 - wy) + bottom * wy
    }
  }
  return out
}

/** 半径 r 的方窗均值（边缘按实际像素数算），横竖各滑一遍，和图片大小成正比。 */
export function boxMean(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const row = y * w
    let sum = 0
    for (let x = 0; x <= Math.min(r, w - 1); x++) sum += src[row + x]
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / (Math.min(x + r, w - 1) - Math.max(x - r, 0) + 1)
      if (x + r + 1 < w) sum += src[row + x + r + 1]
      if (x - r >= 0) sum -= src[row + x - r]
    }
  }
  // 竖向：每列一个 Float64 累加器，按行往下推。每一列的加减顺序和精度与“逐列滑一遍”完全相同（结果逐位一致），
  // 但内存访问是连续的，大图上快约四分之一。
  const sums = new Float64Array(w)
  for (let y = 0; y <= Math.min(r, h - 1); y++) for (let x = 0; x < w; x++) sums[x] += tmp[y * w + x]
  for (let y = 0; y < h; y++) {
    const count = Math.min(y + r, h - 1) - Math.max(y - r, 0) + 1
    const row = y * w
    for (let x = 0; x < w; x++) out[row + x] = sums[x] / count
    if (y + r + 1 < h) for (let x = 0, add = (y + r + 1) * w; x < w; x++) sums[x] += tmp[add + x]
    if (y - r >= 0) for (let x = 0, drop = (y - r) * w; x < w; x++) sums[x] -= tmp[drop + x]
  }
  return out
}

/**
 * 导向滤波（He 等）：以原图亮度为向导，把放大后发虚的蒙版边缘贴回毛发边缘。
 * guide、mask 都是 0..1。
 */
export function guidedFilter(guide: Float32Array, mask: Float32Array, w: number, h: number, r: number, eps: number): Float32Array {
  const n = w * h
  const gg = new Float32Array(n)
  const gm = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    gg[i] = guide[i] * guide[i]
    gm[i] = guide[i] * mask[i]
  }
  const mg = boxMean(guide, w, h, r)
  const mm = boxMean(mask, w, h, r)
  const mgg = boxMean(gg, w, h, r)
  const mgm = boxMean(gm, w, h, r)
  const a = new Float32Array(n)
  const b = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    a[i] = (mgm[i] - mg[i] * mm[i]) / (Math.max(mgg[i] - mg[i] * mg[i], 0) + eps)
    b[i] = mm[i] - a[i] * mg[i]
  }
  const ma = boxMean(a, w, h, r)
  const mb = boxMean(b, w, h, r)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = Math.min(1, Math.max(0, ma[i] * guide[i] + mb[i]))
  return out
}

/**
 * 只留最大的那一块（和它周围一圈毛边），别的零碎清掉。在 4 倍缩小的格子上做连通域。
 * 返回最大块占全部前景的比例，供好坏判断用。
 */
export function keepLargest(mask: Float32Array, w: number, h: number): number {
  const step = 4
  const gw = Math.ceil(w / step)
  const gh = Math.ceil(h / step)
  const on = new Uint8Array(gw * gh)
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) on[y * gw + x] = mask[Math.min(y * step + 2, h - 1) * w + Math.min(x * step + 2, w - 1)] > 0.5 ? 1 : 0
  const label = new Int32Array(gw * gh)
  const stack: number[] = []
  let next = 0
  let best = 0
  let bestSize = 0
  let total = 0
  for (let start = 0; start < on.length; start++) {
    if (!on[start] || label[start]) continue
    label[start] = ++next
    stack.push(start)
    let size = 0
    while (stack.length) {
      const c = stack.pop()!
      size++
      const x = c % gw
      for (const d of [x > 0 ? c - 1 : -1, x < gw - 1 ? c + 1 : -1, c - gw, c + gw]) {
        if (d >= 0 && d < on.length && on[d] && !label[d]) {
          label[d] = next
          stack.push(d)
        }
      }
    }
    total += size
    if (size > bestSize) {
      bestSize = size
      best = next
    }
  }
  if (!best) return 0
  const near = new Float32Array(gw * gh)
  for (let i = 0; i < near.length; i++) near[i] = label[i] === best ? 1 : 0
  const grown = boxMean(near, gw, gh, 6)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (grown[Math.floor(y / step) * gw + Math.floor(x / step)] === 0) mask[y * w + x] = 0
  return bestSize / total
}

export interface MatteStats {
  /** 前景占画面的比例 */
  coverage: number
  /** 半透明像素相对实心像素的比例：越大说明模型越拿不准 */
  ambiguity: number
  largestShare: number
  /** 画面顶边、左右边上是实心前景的比例：切到头顶或两侧，抠出来会是一刀平 */
  top: number
  sides: number
  /** 主体外框（含），没有前景时为 null */
  box: { x: number; y: number; width: number; height: number } | null
}

export function analyze(mask: Float32Array, w: number, h: number, largestShare: number): MatteStats {
  let solid = 0
  let soft = 0
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = mask[y * w + x]
      if (v >= 0.85) solid++
      else if (v > 0.15) soft++
      if (v > 0.08) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  let top = 0
  for (let x = 0; x < w; x++) if (mask[x] > 0.5) top++
  let left = 0
  let right = 0
  for (let y = 0; y < h; y++) {
    if (mask[y * w] > 0.5) left++
    if (mask[y * w + w - 1] > 0.5) right++
  }
  return {
    coverage: (solid + soft / 2) / (w * h),
    ambiguity: soft / Math.max(1, solid),
    largestShare,
    top: top / w,
    sides: Math.max(left, right) / h,
    box: x1 < 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 },
  }
}

/** 抠得够不够好。不够好就退回整张照片（圆窗）的做法。 */
export function isGoodMatte(s: MatteStats): boolean {
  return s.box !== null && s.coverage >= 0.06 && s.coverage <= 0.9 && s.ambiguity <= 0.3 && s.largestShare >= 0.85 && s.top <= 0.12 && s.sides <= 0.35
}

/**
 * 边缘半透明处带着旧背景的颜色：用附近实心处的颜色按透明度往回拉。直接改 rgba 的颜色和 alpha。
 */
export function writeForeground(rgba: Uint8ClampedArray, mask: Float32Array, w: number, h: number, r: number): void {
  const n = w * h
  const weight = new Float32Array(n)
  for (let i = 0; i < n; i++) weight[i] = mask[i] ** 4
  const total = boxMean(weight, w, h, r)
  const channel = new Float32Array(n)
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) channel[i] = rgba[i * 4 + c] * weight[i]
    const mean = boxMean(channel, w, h, r)
    for (let i = 0; i < n; i++) {
      if (mask[i] > 0 && mask[i] < 0.95 && total[i] > 1e-4) rgba[i * 4 + c] += (mean[i] / total[i] - rgba[i * 4 + c]) * (1 - mask[i])
    }
  }
  for (let i = 0; i < n; i++) rgba[i * 4 + 3] = Math.round(mask[i] * 255)
}

/** 抠好的主体：已裁到外框的 RGBA（透明底，边缘去掉了旧背景的颜色）。 */
export interface Cutout {
  width: number
  height: number
  rgba: Uint8ClampedArray<ArrayBuffer>
}

/**
 * 推理之后的全部计算：模型蒙版 → 放大并贴回毛发边缘 → 清零碎 → 判断好坏 → 按外框裁出主体。
 * `rgba` 是 w×h 的照片像素，会被就地改写，所以要交一份自己的；`raw` 是模型输出的 320×320 蒙版。蒙版不合格返回 null。
 * 抠图线程和本线程的退路跑的都是这一个函数，输出逐位相同。不碰 DOM。
 */
export function postprocess(rgba: Uint8ClampedArray, w: number, h: number, raw: Float32Array): Cutout | null {
  const luma = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) luma[i] = (0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]) / 255
  const radius = Math.max(2, Math.round(Math.max(w, h) / 160))
  const mask = guidedFilter(luma, resize(normalize(raw), MODEL_SIZE, MODEL_SIZE, w, h), w, h, radius, 1e-4)
  // 两头压实，免得背景上蒙一层淡影
  for (let i = 0; i < mask.length; i++) mask[i] = Math.min(1, Math.max(0, (mask[i] - 0.3) / 0.6))
  const share = keepLargest(mask, w, h)
  const stats = analyze(mask, w, h, share)
  if (!isGoodMatte(stats)) return null

  writeForeground(rgba, mask, w, h, radius * 2)
  const { x, y, width, height } = stats.box!
  const out = new Uint8ClampedArray(width * height * 4)
  for (let row = 0; row < height; row++) out.set(rgba.subarray(((y + row) * w + x) * 4, ((y + row) * w + x + width) * 4), row * width * 4)
  return { width, height, rgba: out }
}
