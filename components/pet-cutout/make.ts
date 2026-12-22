// 照片 → 抠好的透明底图（或抠不好时的方形裁切）。只在浏览器里跑，按需加载。
// 照片只在本机内存里读和画：这里没有任何网络调用；模型和运行时由 worker 从本站取。
import { MODEL_SIZE, analyze, guidedFilter, isGoodMatte, keepLargest, normalize, resize, toTensor, writeForeground } from './matte'
import { runModel } from './engine'

export interface CutoutRecord {
  blob: Blob
  width: number
  height: number
  kind: 'cutout' | 'photo'
}

const MAX_SIDE = 1280
const SQUARE = 800

function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('canvas')
  ctx.imageSmoothingQuality = 'high'
  return { canvas, ctx }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), type, quality))
}

/** 解码并按 EXIF 转正，长边压到 1280。读不出来返回 null。 */
async function decode(file: Blob): Promise<HTMLCanvasElement | null> {
  let source: CanvasImageSource & { width: number; height: number }
  let done = () => {}
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    source = bitmap
    done = () => bitmap.close()
  } catch {
    const url = URL.createObjectURL(file)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      source = img
    } catch {
      return null
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  try {
    if (!source.width || !source.height) return null
    const scale = Math.min(1, MAX_SIDE / Math.max(source.width, source.height))
    const { canvas, ctx } = canvasOf(Math.max(1, Math.round(source.width * scale)), Math.max(1, Math.round(source.height * scale)))
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    done()
  }
}

/** 抠图。模型跑不了或抠得不好返回 null。 */
async function cut(photo: HTMLCanvasElement): Promise<CutoutRecord | null> {
  const { width: w, height: h } = photo
  const small = canvasOf(MODEL_SIZE, MODEL_SIZE)
  small.ctx.drawImage(photo, 0, 0, MODEL_SIZE, MODEL_SIZE)
  const raw = await runModel(toTensor(small.ctx.getImageData(0, 0, MODEL_SIZE, MODEL_SIZE).data))

  const ctx = photo.getContext('2d')!
  const pixels = ctx.getImageData(0, 0, w, h)
  const luma = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) luma[i] = (0.299 * pixels.data[i * 4] + 0.587 * pixels.data[i * 4 + 1] + 0.114 * pixels.data[i * 4 + 2]) / 255
  const radius = Math.max(2, Math.round(Math.max(w, h) / 160))
  const mask = guidedFilter(luma, resize(normalize(raw), MODEL_SIZE, MODEL_SIZE, w, h), w, h, radius, 1e-4)
  // 两头压实，免得背景上蒙一层淡影
  for (let i = 0; i < mask.length; i++) mask[i] = Math.min(1, Math.max(0, (mask[i] - 0.08) / 0.84))
  const share = keepLargest(mask, w, h)
  const stats = analyze(mask, w, h, share)
  if (!isGoodMatte(stats)) return null

  writeForeground(pixels.data, mask, w, h, radius * 2)
  const { x, y, width, height } = stats.box!
  const out = canvasOf(width, height)
  out.ctx.putImageData(pixels, -x, -y, x, y, width, height)
  return { blob: await toBlob(out.canvas, 'image/png'), width, height, kind: 'cutout' }
}

/** 退路：方形裁切（脸一般偏上），给圆窗用。 */
async function square(photo: HTMLCanvasElement): Promise<CutoutRecord> {
  const side = Math.min(photo.width, photo.height)
  const size = Math.min(SQUARE, side)
  const { canvas, ctx } = canvasOf(size, size)
  ctx.drawImage(photo, (photo.width - side) / 2, (photo.height - side) * 0.42, side, side, 0, 0, size, size)
  return { blob: await toBlob(canvas, 'image/jpeg', 0.9), width: size, height: size, kind: 'photo' }
}

/** 照片读不出来返回 null，其余情况一定有结果。 */
export async function buildCutout(file: Blob): Promise<CutoutRecord | null> {
  const photo = await decode(file)
  if (!photo) return null
  // 先裁好方图：cut 会改画布里的像素
  const fallback = await square(photo)
  try {
    return (await cut(photo)) ?? fallback
  } catch {
    return fallback
  }
}
