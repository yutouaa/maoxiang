/**
 * 浏览器端照片前处理（任务书 T2-2）：
 * 解码 → 按 EXIF 方向转正 → 长边压到 ≤ 1280 px → canvas 重编码成 JPEG（元数据一并丢掉）→ 体积压到 ≈ 500 KB 以内。
 * 原图只在内存里经过这里，不写任何存储，不发往任何地方；上传的是这里输出的副本。
 */
import { buildExifSegment, injectExif, planOutput, readExifOrientation, type Orientation } from "./exif";

export const MAX_SIDE = 1280;
export const TARGET_BYTES = 500 * 1024;
export const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const MIN_QUALITY = 0.5;

export type PhotoErrorCode = "not_image" | "unsupported" | "too_large" | "decode_failed" | "encode_failed";

export class PhotoError extends Error {
  constructor(
    readonly code: PhotoErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "PhotoError";
  }
}

export interface PreparedPhoto {
  /** 处理后的 JPEG：长边 ≤ 1280，无 EXIF，方向已转正 */
  blob: Blob;
  width: number;
  height: number;
  bytes: number;
  /** 预览用的 blob: 地址，用完调 release() */
  url: string;
  release(): void;
}

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i;
const MAYBE_UNDECODABLE = /(heic|heif)/i;

/** 文件看起来是不是图片（有些系统给 HEIC 的 type 是空串，所以也看扩展名）。SVG 不收 */
export function looksLikeImage(file: Pick<File, "type" | "name">): boolean {
  if (/svg/i.test(file.type) || /\.svg$/i.test(file.name)) return false;
  return file.type.startsWith("image/") || IMAGE_EXT.test(file.name);
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("decode"));
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

let autoOrientCache: Promise<boolean> | null = null;

/**
 * 浏览器解码 JPEG 时是不是已经按 EXIF 方向转正了（现代浏览器都是，老内核不是）。
 * 现场造一张 2×1、方向 6 的 JPEG 来试：转正后宽高会变成 1×2。探测失败按「已转正」处理。
 */
export function browserAutoOrients(): Promise<boolean> {
  autoOrientCache ??= (async () => {
    try {
      const c = document.createElement("canvas");
      c.width = 2;
      c.height = 1;
      const blob = await canvasToBlob(c, 0.9);
      if (!blob) return true;
      const raw = new Uint8Array(await blob.arrayBuffer());
      const probe = new Blob([injectExif(raw, buildExifSegment({ orientation: 6 }))], { type: "image/jpeg" });
      const url = URL.createObjectURL(probe);
      try {
        const img = await loadImage(url);
        return img.naturalWidth === 1 && img.naturalHeight === 2;
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch {
      return true;
    }
  })();
  return autoOrientCache;
}

async function readOrientation(file: Blob): Promise<Orientation> {
  // EXIF 在文件头部，APP1 段最长 64 KB
  const head = new Uint8Array(await file.slice(0, 70 * 1024).arrayBuffer());
  return readExifOrientation(head);
}

export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  if (!looksLikeImage(file)) throw new PhotoError("not_image");
  if (file.size > MAX_INPUT_BYTES) throw new PhotoError("too_large");

  const srcUrl = URL.createObjectURL(file);
  let img: HTMLImageElement;
  try {
    img = await loadImage(srcUrl);
  } catch {
    URL.revokeObjectURL(srcUrl);
    throw new PhotoError(MAYBE_UNDECODABLE.test(file.type) || MAYBE_UNDECODABLE.test(file.name) ? "unsupported" : "decode_failed");
  }

  try {
    const rawW = img.naturalWidth;
    const rawH = img.naturalHeight;
    if (!rawW || !rawH) throw new PhotoError("decode_failed");

    // 浏览器已转正：按方向 1 画；没转正：自己按 EXIF 转
    const orientation: Orientation = (await browserAutoOrients()) ? 1 : await readOrientation(file);
    // 浏览器已转正时 naturalWidth/Height 就是显示尺寸，planOutput 按方向 1 算
    const plan = planOutput(rawW, rawH, orientation, MAX_SIDE);

    let scale = 1;
    let blob: Blob | null = null;
    let width = plan.width;
    let height = plan.height;

    // 先降质量，仍超标再缩尺寸，最多三轮
    for (let round = 0; round < 3; round++) {
      width = Math.max(1, Math.round(plan.width * scale));
      height = Math.max(1, Math.round(plan.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new PhotoError("encode_failed");
      // JPEG 没有透明通道：先铺白底，PNG 的透明区才不会变黑
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      const [a, b, c, d, e, f] = plan.matrix;
      ctx.setTransform(a * scale, b * scale, c * scale, d * scale, e * scale, f * scale);
      ctx.drawImage(img, 0, 0);

      for (let q = 0.86; q >= MIN_QUALITY - 1e-9; q -= 0.12) {
        blob = await canvasToBlob(canvas, q);
        if (!blob) throw new PhotoError("encode_failed");
        if (blob.size <= TARGET_BYTES) break;
      }
      if (blob && blob.size <= TARGET_BYTES) break;
      scale *= 0.8;
    }
    if (!blob) throw new PhotoError("encode_failed");

    const url = URL.createObjectURL(blob);
    return {
      blob,
      width,
      height,
      bytes: blob.size,
      url,
      release: () => URL.revokeObjectURL(url),
    };
  } finally {
    URL.revokeObjectURL(srcUrl);
  }
}
