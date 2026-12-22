import { describe, expect, it } from 'vitest'
import { analyze, boxMean, guidedFilter, isGoodMatte, keepLargest, normalize, resize, toTensor, writeForeground } from '@/components/pet-cutout/matte'

const W = 120
const H = 160

/** 在 W×H 的画布上画实心矩形。 */
function rects(...boxes: [number, number, number, number][]): Float32Array {
  const m = new Float32Array(W * H)
  for (const [x0, y0, w, h] of boxes) for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) m[y * W + x] = 1
  return m
}
const judge = (m: Float32Array) => {
  const share = keepLargest(m, W, H)
  return { share, stats: analyze(m, W, H, share) }
}

describe('抠图后处理', () => {
  it('输入张量按通道排开', () => {
    const t = toTensor(new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]))
    expect(t).toHaveLength(6)
    expect(t[0]).toBeCloseTo((1 - 0.485) / 0.229, 5)
    expect(t[1]).toBeCloseTo((0 - 0.485) / 0.229, 5)
    expect(t[3]).toBeCloseTo((1 - 0.456) / 0.224, 5)
  })

  it('模型输出拉到 0..1；一片同值当作什么都没认出来', () => {
    expect([...normalize(new Float32Array([2, 4, 6]))]).toEqual([0, 0.5, 1])
    expect([...normalize(new Float32Array([3, 3, 3]))]).toEqual([0, 0, 0])
  })

  it('放缩和均值不改变常数图', () => {
    const flat = new Float32Array(7 * 5).fill(0.25)
    for (const v of resize(flat, 7, 5, 30, 20)) expect(v).toBeCloseTo(0.25, 5)
    for (const v of boxMean(flat, 7, 5, 3)) expect(v).toBeCloseTo(0.25, 5)
  })

  it('导向滤波把发虚的边收到原图的边上', () => {
    const guide = rects([60, 0, 60, H])
    const soft = resize(resize(guide, W, H, 12, 16), 12, 16, W, H)
    const out = guidedFilter(guide, soft, W, H, 8, 1e-4)
    const row = 80 * W
    expect(out[row + 58]).toBeLessThan(soft[row + 58])
    expect(out[row + 61]).toBeGreaterThan(soft[row + 61])
  })

  it('只留最大的一块，远处的零碎清掉', () => {
    const m = rects([30, 40, 60, 80], [2, 2, 8, 8])
    const share = keepLargest(m, W, H)
    expect(share).toBeGreaterThan(0.9)
    expect(m[5 * W + 5]).toBe(0)
    expect(m[80 * W + 60]).toBe(1)
  })

  it('主体完整、底部贴边：算抠得好，外框准确', () => {
    const { stats } = judge(rects([20, 30, 80, 130]))
    expect(isGoodMatte(stats)).toBe(true)
    expect(stats.box).toEqual({ x: 20, y: 30, width: 80, height: 130 })
  })

  it.each([
    ['什么都没有', rects()],
    ['太小', rects([50, 70, 10, 10])],
    ['几乎整张', rects([1, 1, W - 2, H - 2])],
    ['头顶被画框切掉', rects([20, 0, 80, 120])],
    ['身体横穿出两侧', rects([0, 50, W, 70])],
    ['两块差不多大', rects([5, 40, 45, 80], [70, 40, 45, 80])],
  ])('%s：退回整张照片', (_name, mask) => {
    expect(isGoodMatte(judge(mask).stats)).toBe(false)
  })

  it('大片半透明说明模型拿不准', () => {
    const m = rects([20, 30, 80, 130])
    for (let y = 30; y < 160; y++) for (let x = 20; x < 100; x++) if (x > 45) m[y * W + x] = 0.6
    expect(isGoodMatte(judge(m).stats)).toBe(false)
  })

  it('半透明的边缘往附近实心处的颜色拉，alpha 写进图里', () => {
    const w = 3
    const rgba = new Uint8ClampedArray([200, 0, 0, 255, 100, 0, 100, 255, 0, 0, 200, 255])
    writeForeground(rgba, new Float32Array([1, 0.5, 0]), w, 1, 2)
    expect(rgba[4]).toBeGreaterThan(100)
    expect(rgba[6]).toBeLessThan(100)
    expect([rgba[3], rgba[7], rgba[11]]).toEqual([255, 128, 0])
  })
})
