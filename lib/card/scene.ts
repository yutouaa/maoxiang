// 把抠好的那只放进画里：分享卡、认定书的照片窗口都能用。摆法与 scripts/art/card.mjs 给默认照片拼的那几张相同。
// 只在浏览器里画。照片规则同 compose.ts：不上传、不保存、不进日志，这个文件里不许出现网络调用（tests/card/compose-guard.test.ts 守着）。
import { ComposeError, createCanvas } from './compose'

/** 站内的两张底图：没有主角的画、脚前的花草（都是公版藏品，见 docs/art.md） */
export const SCENE_ART = { back: '/art/card-scene.webp', front: '/art/foreground-v2.webp' } as const

const W = 640
const H = 600
/** 主角最大占这么大，按底边居中 */
const PET = { width: 560, height: 520 }
/** 自家的照片常把身子切断：往下沉一点让花草挡住，两侧的直边淡出去（和 globals.css 的 .pet[data-own] 一致） */
const SINK = 0.05
const FEATHER = 0.05
/** 花草画多宽、往左错开多少、露出多高 */
const PLANTS = { width: 700, left: 30, height: 195 }

export interface SceneOptions {
  back: CanvasImageSource
  front: CanvasImageSource & { width: number; height: number }
  /** 透明底、裁到主体外框的图 */
  pet: CanvasImageSource
  petSize: { width: number; height: number }
  /** 出图放大几倍；窗口比 640 宽时用 */
  scale?: number
}

export function drawScene({ back, front, pet, petSize, scale = 1 }: SceneOptions): HTMLCanvasElement | OffscreenCanvas {
  const canvas = createCanvas(W * scale, H * scale)
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!ctx) throw new ComposeError('当前浏览器不支持画布合成。', 'canvas')
  ctx.scale(scale, scale)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(back, 0, 0, W, H)

  const fit = Math.min(PET.width / petSize.width, PET.height / petSize.height)
  const w = petSize.width * fit
  const h = petSize.height * fit
  ctx.drawImage(feather(pet, w * scale, h * scale), (W - w) / 2, H - h * (1 - SINK), w, h)

  ctx.drawImage(front, -PLANTS.left, H - PLANTS.height, PLANTS.width, (PLANTS.width * front.height) / front.width)
  return canvas
}

/** 左右两边各淡出一小段 */
function feather(pet: CanvasImageSource, width: number, height: number) {
  const canvas = createCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)))
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!ctx) throw new ComposeError('当前浏览器不支持画布合成。', 'canvas')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(pet, 0, 0, canvas.width, canvas.height)
  const fade = ctx.createLinearGradient(0, 0, canvas.width, 0)
  for (const [at, alpha] of [[0, 0], [FEATHER, 1], [1 - FEATHER, 1], [1, 0]]) fade.addColorStop(at, `rgba(0,0,0,${alpha})`)
  ctx.globalCompositeOperation = 'destination-in'
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  return canvas
}
