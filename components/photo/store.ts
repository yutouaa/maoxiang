/**
 * 处理后的照片只放在这块内存里（页面刷新即丢），不进 localStorage、IndexedDB 或任何存储。
 * （从照片里抠出来换进画里的那张另存在本机，归 components/pet-cutout 管。）
 * 用途：
 * 1. 输入页处理完照片后，起盘成功时按结果编号暂存，结果页取出来上传识别；
 * 2. T6 的浏览器端分享卡合成（components/share）按结果编号读取，在 canvas 里叠加，不上传、不保存。
 */
import type { PreparedPhoto } from "./prepare";

const photos = new Map<string, PreparedPhoto>();

export function stashPhoto(readingId: string, photo: PreparedPhoto): void {
  photos.get(readingId)?.release();
  photos.set(readingId, photo);
}

export function peekPhoto(readingId: string): PreparedPhoto | undefined {
  return photos.get(readingId);
}

/** 取走并移出暂存（识别上传用，之后分享卡仍可通过 stashPhoto 再放回） */
export function takePhoto(readingId: string): PreparedPhoto | undefined {
  const p = photos.get(readingId);
  photos.delete(readingId);
  return p;
}

export function dropPhoto(readingId: string): void {
  photos.get(readingId)?.release();
  photos.delete(readingId);
}
