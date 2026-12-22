// 浏览器端照片合成：把用户本地的照片叠到服务端出的分享卡上，输出 1080×1440 PNG。
//
// 硬规则（任务书 T6 照片规则）：照片只在这个文件里被读、被画，**不上传、不保存、不进日志**。
// 所以这个文件里不许出现任何网络调用（fetch、XMLHttpRequest、sendBeacon、WebSocket），
// tests/card/compose-guard.test.ts 会扫描源码守住这一点。
//
// 合成顺序：先把服务端卡片画满画布，再把照片窗口内沿的区域挖空（destination-out），
// 最后在整个窗口外沿的范围里把照片垫在下面（destination-over）。金边盖住照片边缘，没有接缝。

import { CARD_HEIGHT, CARD_WIDTH, PHOTO_WINDOW } from './geometry'

export type PhotoSource = Blob | ImageBitmap | HTMLImageElement | HTMLCanvasElement | OffscreenCanvas
export type TemplateSource = ImageBitmap | HTMLImageElement | HTMLCanvasElement

export interface ComposeOptions {
  template: TemplateSource
  photo: PhotoSource
  /** 裁切时脸大致在照片的纵向位置，0 是顶、1 是底。猫脸通常偏上，默认 0.42。 */
  focusY?: number
  /** 照片窗口；缺省是分享卡的窗口，认定书传自己的圆窗。 */
  window?: { x: number; y: number; width: number; height: number; border: number; radius: number }
  /** 压在窗口上的圆形图案（印戳）。挖窗时会一起被挖掉，垫完照片后从模板原样盖回。 */
  keep?: readonly { cx: number; cy: number; r: number }[]
}

export class ComposeError extends Error {
  constructor(
    message: string,
    readonly code: 'decode' | 'canvas' | 'encode',
  ) {
    super(message)
    this.name = 'ComposeError'
  }
}

interface Decoded {
  source: CanvasImageSource
  width: number
  height: number
  close(): void
}

/** 解码照片，并按 EXIF 方向转正。前处理（T2-2）已经去掉了 EXIF，这里仍然兜底，保证任意方向都对。 */
async function decodePhoto(photo: PhotoSource): Promise<Decoded> {
  if (typeof ImageBitmap !== 'undefined' && photo instanceof ImageBitmap) return { source: photo, width: photo.width, height: photo.height, close() {} }
  if (typeof HTMLImageElement !== 'undefined' && photo instanceof HTMLImageElement) {
    return { source: photo, width: photo.naturalWidth, height: photo.naturalHeight, close() {} }
  }
  if (!(photo instanceof Blob)) return { source: photo, width: photo.width, height: photo.height, close() {} }
  const blob = photo
  try {
    const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' })
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() }
  } catch {
    // 个别旧内核不支持带选项的 createImageBitmap：退回 <img>，它在现代浏览器里默认按 EXIF 转正
  }
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close() {} }
  } catch {
    throw new ComposeError('照片无法解码，请换一张照片。', 'decode')
  } finally {
    // decode() 已完成，画布用的是解码后的位图，可以立刻释放 URL
    URL.revokeObjectURL(url)
  }
}

export function createCanvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height)
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  return c
}

function roundRectPath(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** cover 裁切：保持比例铺满目标框，多出的部分按 focusY 在纵向取舍、横向居中。返回源图上的裁切框。 */
export function coverCrop(srcW: number, srcH: number, dstW: number, dstH: number, focusY = 0.5) {
  const scale = Math.max(dstW / srcW, dstH / srcH)
  const sw = dstW / scale
  const sh = dstH / scale
  const sx = (srcW - sw) / 2
  const sy = Math.min(Math.max((srcH - sh) * focusY, 0), srcH - sh)
  return { sx, sy, sw, sh }
}

export async function composeCardWithPhoto(opts: ComposeOptions): Promise<Blob> {
  const decoded = await decodePhoto(opts.photo)
  try {
    if (decoded.width < 1 || decoded.height < 1) throw new ComposeError('照片是空的，请换一张照片。', 'decode')
    const canvas = createCanvas(CARD_WIDTH, CARD_HEIGHT)
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
    if (!ctx) throw new ComposeError('当前浏览器不支持画布合成。', 'canvas')
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'

    // 1. 整张卡
    ctx.globalCompositeOperation = 'source-over'
    ctx.drawImage(opts.template, 0, 0, CARD_WIDTH, CARD_HEIGHT)

    // 2. 挖空窗口内沿（里面原来是剪影）
    const win = opts.window ?? PHOTO_WINDOW
    ctx.globalCompositeOperation = 'destination-out'
    roundRectPath(ctx, win.x + win.border, win.y + win.border, win.width - win.border * 2, win.height - win.border * 2, win.radius - win.border)
    ctx.fillStyle = '#000'
    ctx.fill()

    // 3. 把照片垫在下面，铺满整个窗口外沿，金边盖住边缘
    ctx.globalCompositeOperation = 'destination-over'
    ctx.save()
    roundRectPath(ctx, win.x, win.y, win.width, win.height, win.radius - 2)
    ctx.clip()
    const { sx, sy, sw, sh } = coverCrop(decoded.width, decoded.height, win.width, win.height, opts.focusY ?? 0.42)
    ctx.drawImage(decoded.source, sx, sy, sw, sh, win.x, win.y, win.width, win.height)
    ctx.restore()
    ctx.globalCompositeOperation = 'source-over'

    // 4. 印戳压在照片上面
    for (const { cx, cy, r } of opts.keep ?? []) {
      ctx.save()
      ctx.beginPath()
      ctx.arc(cx, cy, r - 1, 0, Math.PI * 2)
      ctx.clip()
      ctx.drawImage(opts.template, 0, 0, CARD_WIDTH, CARD_HEIGHT)
      ctx.restore()
    }

    return await encodePng(canvas)
  } finally {
    decoded.close()
  }
}

/** 不加照片时的导出：把服务端卡片原样画进画布再编码，供「分享」按钮取文件用（不需要任何网络调用）。 */
export async function templateToBlob(template: TemplateSource): Promise<Blob> {
  const canvas = createCanvas(CARD_WIDTH, CARD_HEIGHT)
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!ctx) throw new ComposeError('当前浏览器不支持画布合成。', 'canvas')
  ctx.drawImage(template, 0, 0, CARD_WIDTH, CARD_HEIGHT)
  return encodePng(canvas)
}

async function encodePng(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Blob> {
  try {
    if ('convertToBlob' in canvas) return await canvas.convertToBlob({ type: 'image/png' })
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob 返回空'))), 'image/png'))
  } catch {
    throw new ComposeError('图片导出失败，请重试。', 'encode')
  }
}
