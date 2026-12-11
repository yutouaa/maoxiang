import sharp from "sharp";
import type { PhotoInput } from "@/lib/contracts";

/**
 * 照片入模型之前的服务端处理（全程在内存里，不落盘）：
 * - 解码再编码成 JPEG：EXIF、GPS、ICC 与其他元数据都不会带进输出，非图片内容也过不去；
 * - 按 EXIF 方向转正（转正之后方向标记也不留）；
 * - 限制解码像素，挡住「很小的文件解出巨大画面」的解压炸弹；
 * - 长边缩到 MAX_LONG_EDGE 以内（只缩不放），既省传给模型的 token，也少带细节；
 * - 带透明通道的图铺白底；动图只取第一帧。
 * 发给模型的是这里的输出，原始字节处理完即丢弃。
 */

/** 解码前允许的最大像素数（约 2500 万，覆盖 5000 万像素以下手机图的常见降采样导出，挡住炸弹）。 */
export const MAX_INPUT_PIXELS = 25_000_000;
export const MAX_LONG_EDGE = 1280;
export const OUTPUT_JPEG_QUALITY = 85;
export const OUTPUT_MIME = "image/jpeg";

export type SanitizeResult =
  | { ok: true; photo: PhotoInput; width: number; height: number }
  | { ok: false; failure: "undecodable" | "too_many_pixels" };

export async function sanitizePhoto(photo: PhotoInput): Promise<SanitizeResult> {
  try {
    const input = Buffer.from(photo.bytes.buffer, photo.bytes.byteOffset, photo.bytes.byteLength);
    const { data, info } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" })
      .rotate()
      .resize({ width: MAX_LONG_EDGE, height: MAX_LONG_EDGE, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .toColourspace("srgb")
      .jpeg({ quality: OUTPUT_JPEG_QUALITY })
      .toBuffer({ resolveWithObject: true });
    return { ok: true, photo: { bytes: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), mimeType: OUTPUT_MIME }, width: info.width, height: info.height };
  } catch (e) {
    return { ok: false, failure: /pixel limit/i.test((e as Error).message) ? "too_many_pixels" : "undecodable" };
  }
}
