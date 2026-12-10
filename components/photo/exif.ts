/**
 * JPEG / EXIF 的纯函数：读方向、算画布变换、检查有没有元数据，以及造一个最小 EXIF 段（探测浏览器是否自动转正、测试用）。
 * 不依赖 DOM，Node 里也能跑，单测见 tests/t2/exif.test.ts。
 */

export type Orientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** 读 JPEG 的 EXIF 方向（1 到 8）。不是 JPEG、没有 EXIF、数据损坏都返回 1（不转） */
export function readExifOrientation(bytes: Uint8Array): Orientation {
  const seg = findExifSegment(bytes);
  if (!seg) return 1;
  const tiff = seg.tiffStart;
  const little = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49;
  const big = bytes[tiff] === 0x4d && bytes[tiff + 1] === 0x4d;
  if (!little && !big) return 1;
  const u16 = (p: number) => (p + 2 <= seg.end ? (little ? bytes[p] | (bytes[p + 1] << 8) : (bytes[p] << 8) | bytes[p + 1]) : -1);
  const u32 = (p: number) =>
    p + 4 <= seg.end
      ? little
        ? (bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24)) >>> 0
        : ((bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3]) >>> 0
      : -1;
  if (u16(tiff + 2) !== 0x2a) return 1;
  const ifd = u32(tiff + 4);
  if (ifd < 8) return 1;
  const count = u16(tiff + ifd);
  if (count < 0 || count > 512) return 1;
  for (let i = 0; i < count; i++) {
    const entry = tiff + ifd + 2 + i * 12;
    if (u16(entry) === 0x0112) {
      const v = u16(entry + 8);
      return v >= 1 && v <= 8 ? (v as Orientation) : 1;
    }
  }
  return 1;
}

interface ExifSegment {
  /** TIFF 头的位置 */
  tiffStart: number;
  /** 段结束位置（不含） */
  end: number;
}

function* jpegSegments(bytes: Uint8Array): Generator<{ marker: number; start: number; end: number }> {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return;
  let p = 2;
  while (p + 4 <= bytes.length) {
    if (bytes[p] !== 0xff) return;
    let marker = bytes[p + 1];
    while (marker === 0xff && p + 2 < bytes.length) {
      p++;
      marker = bytes[p + 1];
    }
    if (marker === 0xda || marker === 0xd9) return; // 图像数据开始或结束，元数据都在它前面
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      p += 2;
      continue;
    }
    const len = (bytes[p + 2] << 8) | bytes[p + 3];
    if (len < 2) return;
    const end = Math.min(p + 2 + len, bytes.length);
    yield { marker, start: p + 4, end };
    p = p + 2 + len;
  }
}

function startsWithAscii(bytes: Uint8Array, at: number, text: string): boolean {
  for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false;
  return true;
}

function findExifSegment(bytes: Uint8Array): ExifSegment | null {
  for (const s of jpegSegments(bytes)) {
    if (s.marker === 0xe1 && startsWithAscii(bytes, s.start, "Exif\0\0")) return { tiffStart: s.start + 6, end: s.end };
  }
  return null;
}

/**
 * 这个 JPEG 里有没有会泄露信息的元数据：EXIF、XMP（APP1）、Photoshop/IPTC（APP13）、注释（COM）。
 * 只用来验证「canvas 重编码后元数据为空」，不是通用解析器。
 */
export function jpegMetadataKinds(bytes: Uint8Array): string[] {
  const kinds: string[] = [];
  for (const s of jpegSegments(bytes)) {
    if (s.marker === 0xe1) kinds.push(startsWithAscii(bytes, s.start, "Exif\0\0") ? "exif" : "xmp");
    else if (s.marker === 0xed) kinds.push("iptc");
    else if (s.marker === 0xfe) kinds.push("comment");
  }
  return kinds;
}

export interface OutputPlan {
  /** 输出画布尺寸 */
  width: number;
  height: number;
  /** ctx.setTransform 的六个参数，已包含缩放与方向修正 */
  matrix: [number, number, number, number, number, number];
}

/**
 * 按方向与最长边上限算出输出尺寸和画布变换。
 * rawW、rawH 是未转正的像素尺寸；返回的变换把原图 (0,0)-(rawW,rawH) 画满输出画布。
 */
export function planOutput(rawW: number, rawH: number, orientation: Orientation, maxSide: number): OutputPlan {
  const swap = orientation >= 5;
  const dispW = swap ? rawH : rawW;
  const dispH = swap ? rawW : rawH;
  const scale = Math.min(1, maxSide / Math.max(dispW, dispH));
  const width = Math.max(1, Math.round(dispW * scale));
  const height = Math.max(1, Math.round(dispH * scale));
  const sx = width / dispW;
  const sy = height / dispH;
  const w = rawW;
  const h = rawH;
  const base: Record<Orientation, [number, number, number, number, number, number]> = {
    1: [1, 0, 0, 1, 0, 0],
    2: [-1, 0, 0, 1, w, 0],
    3: [-1, 0, 0, -1, w, h],
    4: [1, 0, 0, -1, 0, h],
    5: [0, 1, 1, 0, 0, 0],
    6: [0, 1, -1, 0, h, 0],
    7: [0, -1, -1, 0, h, w],
    8: [0, -1, 1, 0, 0, w],
  };
  const [a, b, c, d, e, f] = base[orientation];
  return { width, height, matrix: [a * sx, b * sy, c * sx, d * sy, e * sx, f * sy] };
}

export interface ExifSpec {
  orientation?: Orientation;
  /** 带上 GPS 经纬度（测试「处理后元数据为空」用） */
  gps?: { lat: number; lon: number };
}

/** 造一个最小的 EXIF APP1 段（含 FFE1 与长度），小端序 */
export function buildExifSegment(spec: ExifSpec): Uint8Array<ArrayBuffer> {
  const out: number[] = [];
  const push16 = (v: number) => out.push(v & 0xff, (v >> 8) & 0xff);
  const push32 = (v: number) => out.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff);
  // TIFF 头：II 0x002A，IFD0 偏移 8
  out.push(0x49, 0x49);
  push16(0x2a);
  push32(8);
  const entries: Array<{ tag: number; type: number; count: number; value: number }> = [];
  if (spec.orientation) entries.push({ tag: 0x0112, type: 3, count: 1, value: spec.orientation });
  // GPS IFD 偏移要等 IFD0 长度确定后回填
  const ifd0Len = 2 + (entries.length + (spec.gps ? 1 : 0)) * 12 + 4;
  const gpsOffset = 8 + ifd0Len;
  if (spec.gps) entries.push({ tag: 0x8825, type: 4, count: 1, value: gpsOffset });
  push16(entries.length);
  for (const e of entries) {
    push16(e.tag);
    push16(e.type);
    push32(e.count);
    if (e.type === 3) {
      push16(e.value);
      push16(0);
    } else push32(e.value);
  }
  push32(0); // 下一个 IFD：无
  if (spec.gps) {
    // GPS IFD：纬度参考、纬度、经度参考、经度（有理数放在 IFD 后面）
    const gpsEntries = 4;
    const gpsIfdLen = 2 + gpsEntries * 12 + 4;
    const ratBase = gpsOffset + gpsIfdLen;
    const deg = (v: number): Array<[number, number]> => {
      const a = Math.abs(v);
      const d = Math.floor(a);
      const m = Math.floor((a - d) * 60);
      const s = Math.round(((a - d) * 60 - m) * 60 * 100);
      return [
        [d, 1],
        [m, 1],
        [s, 100],
      ];
    };
    push16(gpsEntries);
    const ascii = (tag: number, ch: string) => {
      push16(tag);
      push16(2);
      push32(2);
      out.push(ch.charCodeAt(0), 0, 0, 0);
    };
    ascii(0x0001, spec.gps.lat >= 0 ? "N" : "S");
    push16(0x0002);
    push16(5);
    push32(3);
    push32(ratBase);
    ascii(0x0003, spec.gps.lon >= 0 ? "E" : "W");
    push16(0x0004);
    push16(5);
    push32(3);
    push32(ratBase + 24);
    push32(0);
    for (const v of [spec.gps.lat, spec.gps.lon]) {
      for (const [n, d] of deg(v)) {
        push32(n);
        push32(d);
      }
    }
  }
  const body = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0, 0, ...out]); // "Exif\0\0" + TIFF
  const len = body.length + 2;
  const seg = new Uint8Array(4 + body.length);
  seg[0] = 0xff;
  seg[1] = 0xe1;
  seg[2] = (len >> 8) & 0xff;
  seg[3] = len & 0xff;
  seg.set(body, 4);
  return seg;
}

/** 把 EXIF 段插到 JPEG 的 SOI 之后（原有 EXIF 不处理，调用方给的是不含 EXIF 的 JPEG） */
export function injectExif(jpeg: Uint8Array, segment: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(jpeg.length + segment.length);
  out.set(jpeg.subarray(0, 2), 0);
  out.set(segment, 2);
  out.set(jpeg.subarray(2), 2 + segment.length);
  return out;
}
