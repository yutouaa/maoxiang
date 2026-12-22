import type { Page } from "@playwright/test";
import { buildExifSegment, injectExif, type Orientation } from "../../components/photo/exif";

export interface TestPhoto {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/**
 * 在浏览器里用 canvas 画一张「左半红、右半蓝」的原始 JPEG（不含 EXIF），再在 Node 里按需注入 EXIF。
 * 转正后：方向 6 → 上红下蓝；方向 8 → 上蓝下红。
 */
export async function makeJpeg(
  page: Page,
  opts: { width: number; height: number; orientation?: Orientation; gps?: boolean; name?: string },
): Promise<TestPhoto> {
  const bytes = await page.evaluate(async ({ width, height }) => {
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(0, 0, width / 2, height);
    ctx.fillStyle = "#0000ff";
    ctx.fillRect(width / 2, 0, width / 2, height);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), "image/jpeg", 0.92));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, opts);
  let raw = new Uint8Array(bytes);
  if (opts.orientation || opts.gps) {
    raw = injectExif(raw, buildExifSegment({ orientation: opts.orientation, gps: opts.gps ? { lat: 31.2304, lon: 121.4737 } : undefined }));
  }
  return { name: opts.name ?? "cat.jpg", mimeType: "image/jpeg", buffer: Buffer.from(raw) };
}

/** 选照片框里的预览图。画里换上的那只也是 blob: 地址，但它们的 alt 是空的。 */
const PREVIEW = 'img[src^="blob:"]:not([alt=""])';

/**
 * 读预览图的尺寸和红蓝采样。直接把 <img> 画到 canvas 上取像素，不 fetch blob 地址
 * （站点 CSP 的 connect-src 只允许本域名，fetch(blob:) 会被拦，这正是线上的行为）。
 */
export async function inspectPreview(page: Page) {
  return page.evaluate(async (selector) => {
    const img = document.querySelector<HTMLImageElement>(selector)!;
    // 尺寸文字出来时图不一定载完了（decoding="async"，慢机器上尤其明显），等解码完再读
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const at = (fx: number, fy: number) => {
      const d = ctx.getImageData(Math.floor(c.width * fx), Math.floor(c.height * fy), 1, 1).data;
      return d[0] > 180 && d[2] < 80 ? "red" : d[2] > 180 && d[0] < 80 ? "blue" : `other(${d[0]},${d[1]},${d[2]})`;
    };
    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      top: at(0.5, 0.2),
      bottom: at(0.5, 0.8),
      left: at(0.2, 0.5),
      right: at(0.8, 0.5),
    };
  }, PREVIEW);
}

/** 读预览图的原始字节。需要 fetch(blob:)，所以只能在 bypassCSP 的上下文里用 */
export async function previewBytes(page: Page): Promise<{ bytes: number[]; type: string; size: number }> {
  return page.evaluate(async (selector) => {
    const img = document.querySelector<HTMLImageElement>(selector)!;
    const blob = await (await fetch(img.src)).blob();
    return { bytes: Array.from(new Uint8Array(await blob.arrayBuffer())), type: blob.type, size: blob.size };
  }, PREVIEW);
}
