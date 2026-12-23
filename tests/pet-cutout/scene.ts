// 抠图回归测试用的假场景：照片像素与模型蒙版都由固定种子造出，只用四则运算、开方和整数运算，
// 在任何平台上结果相同。画面：渐变带噪点的背景，前面坐着一个椭圆身子加圆脑袋的“主体”（底边贴着画面下沿）。
import { MODEL_SIZE } from '@/components/pet-cutout/matte'

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 点 (u, v)（0..1，v 向下）在主体里有多深：<0 在外面，0..1 之间是边缘，>=1 在里面。 */
function depth(u: number, v: number, edge: number): number {
  const body = Math.sqrt(((u - 0.5) / 0.3) ** 2 + ((v - 0.78) / 0.3) ** 2)
  const head = Math.sqrt(((u - 0.5) / 0.17) ** 2 + ((v - 0.4) / 0.17) ** 2)
  const d = Math.min(body, head)
  return Math.min(1, Math.max(0, (1 - d) / edge + 0.5))
}

export interface Scene {
  w: number
  h: number
  /** 照片像素，RGBA */
  rgba: Uint8ClampedArray<ArrayBuffer>
  /** 模型输出：320×320，边缘柔和，值域不是 0..1（postprocess 会自己拉伸） */
  raw: Float32Array
}

export function makeScene(w: number, h: number, seed = 1): Scene {
  const rand = rng(seed)
  const rgba = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w
      const v = (y + 0.5) / h
      const inside = depth(u, v, 0.04)
      const fur = 0.5 + 0.5 * rand()
      const i = (y * w + x) * 4
      // 背景偏冷的渐变，主体偏暖，边缘处两种颜色按深度混合（就是要去掉的“旧背景的颜色”）
      const bg = [40 + 90 * u, 70 + 60 * v, 120 + 40 * rand()]
      const fg = [200 * fur, 140 * fur, 70 * fur]
      for (let c = 0; c < 3; c++) rgba[i + c] = bg[c] * (1 - inside) + fg[c] * inside
      rgba[i + 3] = 255
    }
  }
  const raw = new Float32Array(MODEL_SIZE * MODEL_SIZE)
  for (let y = 0; y < MODEL_SIZE; y++) {
    for (let x = 0; x < MODEL_SIZE; x++) {
      raw[y * MODEL_SIZE + x] = -3 + 7 * depth((x + 0.5) / MODEL_SIZE, (y + 0.5) / MODEL_SIZE, 0.1) + 0.02 * rand()
    }
  }
  return { w, h, rgba, raw }
}

/** 什么都没认出来：全图一个值。 */
export function blankRaw(): Float32Array {
  return new Float32Array(MODEL_SIZE * MODEL_SIZE).fill(0.5)
}
