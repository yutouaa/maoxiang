import { describe, expect, it } from "vitest";
import {
  buildExifSegment,
  injectExif,
  jpegMetadataKinds,
  planOutput,
  readExifOrientation,
  type Orientation,
} from "@/components/photo/exif";

/** 最小的合法 JPEG 骨架：SOI + JFIF(APP0) + SOS 开头 + EOI。不能解码，但足够测段解析 */
const BARE_JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  0xff, 0xda, 0x00, 0x04, 0x00, 0x00, 0x12, 0x34, 0xff, 0xd9,
]);

describe("读 EXIF 方向", () => {
  for (const o of [1, 2, 3, 4, 5, 6, 7, 8] as Orientation[]) {
    it(`方向 ${o}`, () => {
      const jpeg = injectExif(BARE_JPEG, buildExifSegment({ orientation: o }));
      expect(readExifOrientation(jpeg)).toBe(o);
    });
  }
  it("没有 EXIF、不是 JPEG、被截断时都当作 1", () => {
    expect(readExifOrientation(BARE_JPEG)).toBe(1);
    expect(readExifOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(1);
    const jpeg = injectExif(BARE_JPEG, buildExifSegment({ orientation: 6 }));
    expect(readExifOrientation(jpeg.subarray(0, 14))).toBe(1);
    expect(readExifOrientation(new Uint8Array())).toBe(1);
  });
  it("带 GPS 的 EXIF 也能读到方向", () => {
    const jpeg = injectExif(BARE_JPEG, buildExifSegment({ orientation: 8, gps: { lat: 31.2304, lon: 121.4737 } }));
    expect(readExifOrientation(jpeg)).toBe(8);
  });
  it("方向值越界（0、9）当作 1", () => {
    const seg = buildExifSegment({ orientation: 6 });
    // 方向值在 TIFF 头(8) + 条目数(2) + 8 之后：Exif\0\0(6) + 头部之后 offset 4+6+8+2+8
    const bad = new Uint8Array(seg);
    bad[4 + 6 + 8 + 2 + 8] = 9;
    expect(readExifOrientation(injectExif(BARE_JPEG, bad))).toBe(1);
    bad[4 + 6 + 8 + 2 + 8] = 0;
    expect(readExifOrientation(injectExif(BARE_JPEG, bad))).toBe(1);
  });
});

describe("元数据检查", () => {
  it("干净 JPEG 没有元数据，注入 EXIF 后能查出", () => {
    expect(jpegMetadataKinds(BARE_JPEG)).toEqual([]);
    expect(jpegMetadataKinds(injectExif(BARE_JPEG, buildExifSegment({ orientation: 6, gps: { lat: 1, lon: 2 } })))).toEqual(["exif"]);
  });
});

describe("画布变换：把原图四个角映射到转正后的位置", () => {
  const W = 400;
  const H = 200;
  const map = (m: number[], x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const round = (p: number[]) => p.map((v) => Math.round(v));

  it("方向 1：不变", () => {
    const p = planOutput(W, H, 1, 1280);
    expect([p.width, p.height]).toEqual([400, 200]);
    expect(round(map(p.matrix, W, H))).toEqual([400, 200]);
  });
  it("方向 6（顺时针转 90°）：原左上角到右上角，原右上角到右下角，输出宽高互换", () => {
    const p = planOutput(W, H, 6, 1280);
    expect([p.width, p.height]).toEqual([200, 400]);
    expect(round(map(p.matrix, 0, 0))).toEqual([200, 0]);
    expect(round(map(p.matrix, W, 0))).toEqual([200, 400]);
  });
  it("方向 8（逆时针转 90°）：原左上角到左下角，原右上角到左上角", () => {
    const p = planOutput(W, H, 8, 1280);
    expect([p.width, p.height]).toEqual([200, 400]);
    expect(round(map(p.matrix, 0, 0))).toEqual([0, 400]);
    expect(round(map(p.matrix, W, 0))).toEqual([0, 0]);
  });
  it("方向 3（转 180°）：原左上角到右下角", () => {
    const p = planOutput(W, H, 3, 1280);
    expect(round(map(p.matrix, 0, 0))).toEqual([400, 200]);
  });
  it("方向 2、4 是镜像", () => {
    expect(round(map(planOutput(W, H, 2, 1280).matrix, 0, 0))).toEqual([400, 0]);
    expect(round(map(planOutput(W, H, 4, 1280).matrix, 0, 0))).toEqual([0, 200]);
  });
  it("方向 5、7 是转置与反转置", () => {
    expect(round(map(planOutput(W, H, 5, 1280).matrix, W, 0))).toEqual([0, 400]);
    expect(round(map(planOutput(W, H, 7, 1280).matrix, 0, 0))).toEqual([200, 400]);
  });
  it("所有方向下原图整幅都落在输出画布内", () => {
    for (const o of [1, 2, 3, 4, 5, 6, 7, 8] as Orientation[]) {
      const p = planOutput(W, H, o, 1280);
      for (const [x, y] of [
        [0, 0],
        [W, 0],
        [0, H],
        [W, H],
      ]) {
        const [X, Y] = map(p.matrix, x, y);
        expect(X).toBeGreaterThanOrEqual(-1e-6);
        expect(Y).toBeGreaterThanOrEqual(-1e-6);
        expect(X).toBeLessThanOrEqual(p.width + 1e-6);
        expect(Y).toBeLessThanOrEqual(p.height + 1e-6);
      }
    }
  });
});

describe("缩放到长边 ≤ 1280", () => {
  it("大图按转正后的长边缩，保持比例", () => {
    const p = planOutput(4032, 3024, 6, 1280); // 手机竖拍：原始 4032×3024，方向 6
    expect(p.height).toBe(1280);
    expect(p.width).toBe(960);
  });
  it("小图不放大", () => {
    const p = planOutput(300, 200, 1, 1280);
    expect([p.width, p.height]).toEqual([300, 200]);
  });
  it("极端长图至少 1 像素", () => {
    const p = planOutput(10000, 1, 1, 1280);
    expect(p.width).toBe(1280);
    expect(p.height).toBe(1);
  });
});
