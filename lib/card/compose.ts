// 浏览器端照片合成：把用户本地的照片叠到服务端出的分享卡、认定书上，输出 1080×1440 PNG。
//
// 硬规则（任务书 T6 照片规则）：照片只在这个文件里被读、被画，**不上传、不保存、不进日志**。
// 所以这个文件里不许出现任何网络调用（fetch、XMLHttpRequest、sendBeacon、WebSocket），
// tests/card/compose-guard.test.ts 会扫描源码守住这一点。
//
// 合成顺序：先把服务端卡片画满画布，再把照片窗口内沿的区域挖空（destination-out），
// 最后在整个窗口外沿的范围里把照片垫在下面（destination-over）。金边盖住照片边缘，没有接缝。

import { CARD_HEIGHT, CARD_WIDTH, CERT_SCENE, PHOTO_WINDOW, placePet } from './geometry'

export type PhotoSource = Blob | ImageBitmap | HTMLImageElement | HTMLCanvasElement | OffscreenCanvas
export type TemplateSource = ImageBitmap | HTMLImageElement | HTMLCanvasElement

export interface ComposeOptions {
  template: TemplateSource
  photo: PhotoSource
  /** 裁切时脸大致在照片的纵向位置，0 是顶、1 是底。猫脸通常偏上，默认 0.42。 */
  focusY?: number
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
    const win = PHOTO_WINDOW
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

    return await encodePng(canvas)
  } finally {
    decoded.close()
  }
}

export interface CertificatePet {
  source: PhotoSource
  /** 抠好的透明图直接站进花卷；没抠出来的整张照片放进圆窗 */
  kind: 'cutout' | 'photo'
}

/**
 * 把猫贴到认定书上：服务端给的底图里中间是空的花卷，猫画上去之后，
 * 再把底板和方印从底图原样盖回来，猫就像从底板后面探出身子。
 */
export async function composeCertificate(template: TemplateSource, pet: CertificatePet): Promise<Blob> {
  const decoded = await decodePhoto(pet.source)
  try {
    if (decoded.width < 1 || decoded.height < 1) throw new ComposeError('照片是空的，请换一张照片。', 'decode')
    const canvas = createCanvas(CARD_WIDTH, CARD_HEIGHT)
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
    if (!ctx) throw new ComposeError('当前浏览器不支持画布合成。', 'canvas')
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(template, 0, 0, CARD_WIDTH, CARD_HEIGHT)

    const shadow = (blur: number, offsetY: number, color: string) => {
      ctx.shadowBlur = blur
      ctx.shadowOffsetY = offsetY
      ctx.shadowColor = color
    }
    if (pet.kind === 'cutout') {
      const at = placePet(decoded.width, decoded.height)
      shadow(40, 16, 'rgba(70, 18, 34, 0.34)')
      ctx.drawImage(decoded.source, at.x, at.y, at.width, at.height)
    } else {
      const { cx, cy, outer, inner } = CERT_SCENE.window
      const circle = (r: number) => {
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
      }
      shadow(40, 18, 'rgba(95, 20, 32, 0.22)')
      circle(outer)
      ctx.fillStyle = '#fffaf6'
      ctx.fill()
      shadow(0, 0, 'transparent')
      ctx.strokeStyle = '#c39a4e'
      for (const [r, width] of [[outer - 1.5, 3], [inner + 10, 2]] as const) {
        circle(r)
        ctx.lineWidth = width
        ctx.stroke()
      }
      ctx.save()
      circle(inner)
      ctx.clip()
      const { sx, sy, sw, sh } = coverCrop(decoded.width, decoded.height, inner * 2, inner * 2, 0.42)
      ctx.drawImage(decoded.source, sx, sy, sw, sh, cx - inner, cy - inner, inner * 2, inner * 2)
      ctx.restore()
    }
    shadow(0, 0, 'transparent')

    // 底板：整条从底图盖回来
    const { panelTop } = CERT_SCENE
    ctx.drawImage(template, 0, panelTop, CARD_WIDTH, CARD_HEIGHT - panelTop, 0, panelTop, CARD_WIDTH, CARD_HEIGHT - panelTop)
    // 方印有一截高出底板，按它自己的斜方框盖回来
    const stamp = CERT_SCENE.stamp
    ctx.save()
    ctx.translate(stamp.cx, stamp.cy)
    ctx.rotate((stamp.angle * Math.PI) / 180)
    ctx.beginPath()
    ctx.rect(-stamp.size / 2, -stamp.size / 2, stamp.size, stamp.size)
    ctx.clip()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(template, 0, 0, CARD_WIDTH, CARD_HEIGHT)
    ctx.restore()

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
