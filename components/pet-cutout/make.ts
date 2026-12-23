// 照片 → 抠好的透明底图（或抠不好时的方形裁切）。只在浏览器里跑，按需加载。
// 照片只在本机内存里读和画：这里没有任何网络调用；模型和运行时由 worker 从本站取。
import { MODEL_SIZE, toTensor } from './matte'
import { runModel } from './engine'
import { startPost } from './post'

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

/** 抠图。模型跑不了或抠得不好返回 null。推理之后的计算在另一个线程里做（post.ts），这里只取像素、写像素。 */
async function cut(photo: HTMLCanvasElement): Promise<CutoutRecord | null> {
  const { width: w, height: h } = photo
  const small = canvasOf(MODEL_SIZE, MODEL_SIZE)
  small.ctx.drawImage(photo, 0, 0, MODEL_SIZE, MODEL_SIZE)
  const input = toTensor(small.ctx.getImageData(0, 0, MODEL_SIZE, MODEL_SIZE).data)

  const post = startPost()
  try {
    const raw = await runModel(input)
    // getImageData 取的是副本，photo 画布不会被改；线程失败要重取时也是原样的照片
    const grab = () => photo.getContext('2d')!.getImageData(0, 0, w, h).data
    const cutout = await post.run(grab, w, h, raw)
    if (!cutout) return null
    const out = canvasOf(cutout.width, cutout.height)
    out.ctx.putImageData(new ImageData(cutout.rgba, cutout.width, cutout.height), 0, 0)
    return { blob: await toBlob(out.canvas, 'image/png'), width: cutout.width, height: cutout.height, kind: 'cutout' }
  } finally {
    post.close()
  }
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
  try {
    const cutout = await cut(photo)
    if (cutout) return cutout
  } catch {
    // 推理线程起不来、超时、后处理出错：都退回方形
  }
  return square(photo)
}
