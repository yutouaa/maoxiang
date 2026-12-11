import sharp from 'sharp'

export type Rgb = [number, number, number]

/** 四象限色块：左上红、右上绿、左下蓝、右下黄。用它能一眼看出方向对不对。 */
export const QUADRANT: Record<'tl' | 'tr' | 'bl' | 'br', Rgb> = {
  tl: [220, 40, 40],
  tr: [40, 200, 60],
  bl: [40, 70, 220],
  br: [230, 210, 40],
}

export function quadrantRaw(width: number, height: number): Buffer {
  const buf = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = QUADRANT[`${y < height / 2 ? 't' : 'b'}${x < width / 2 ? 'l' : 'r'}` as keyof typeof QUADRANT]
      const i = (y * width + x) * 3
      buf[i] = c[0]
      buf[i + 1] = c[1]
      buf[i + 2] = c[2]
    }
  }
  return buf
}

/** 像素不转，只写 EXIF 方向标记：浏览器显示时才会转正，和手机直出的照片一样。 */
export function jpegWithOrientation(width: number, height: number, orientation: number): Promise<Buffer> {
  return sharp(quadrantRaw(width, height), { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
    .withMetadata({ orientation })
    .toBuffer()
}

export function solidJpeg(width: number, height: number, color: Rgb): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: color[0], g: color[1], b: color[2] } } })
    .jpeg({ quality: 92 })
    .toBuffer()
}

export async function decodeRaw(png: Buffer) {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

export function pixel(img: { data: Buffer; width: number }, x: number, y: number): Rgb {
  const i = (Math.round(y) * img.width + Math.round(x)) * 3
  return [img.data[i], img.data[i + 1], img.data[i + 2]]
}

export function near(a: Rgb, b: Rgb, tol = 45): boolean {
  return Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol && Math.abs(a[2] - b[2]) <= tol
}
