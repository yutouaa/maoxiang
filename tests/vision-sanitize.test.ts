import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { fixedClock } from "@/lib/contracts";
import { createScriptedModel } from "@/lib/platform/model";
import { redact } from "@/lib/platform/log";
import { createVisionAdapter, MAX_INPUT_PIXELS, MAX_LONG_EDGE, sanitizePhoto } from "@/lib/vision";
import { catSpec, extractAnswer, route } from "./vision-helpers";

const GOOD_INSPECT = JSON.stringify({ 主体: "猫", 只数: "1", 脸部: "正脸", 占画面: "大", 清晰: "清楚", 有人脸: false, 不宜内容: false });
const clock = fixedClock("2026-12-10T00:00:00+08:00");

/** 带 GPS 与相机信息的 JPEG。 */
async function jpegWithGps(width = 64, height = 48): Promise<Uint8Array> {
  const buf = await sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } })
    .jpeg()
    .withExif({
      IFD0: { Make: "SecretCam", Model: "X100" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "31/1 12/1 3456/100", GPSLongitudeRef: "E", GPSLongitude: "121/1 28/1 1234/100" },
    })
    .toBuffer();
  return new Uint8Array(buf);
}

const imageFiles = (dir: string) => readdirSync(dir).filter((f) => /\.(jpe?g|png|webp|gif)$/i.test(f)).sort();

describe("照片处理：sanitizePhoto", () => {
  it("输入确实带 GPS，输出没有任何元数据（EXIF、GPS、相机型号都不在字节里）", async () => {
    const input = await jpegWithGps();
    const before = await sharp(input).metadata();
    expect(before.exif).toBeDefined();
    expect(Buffer.from(input).includes("SecretCam")).toBe(true);

    const r = await sanitizePhoto({ bytes: input, mimeType: "image/jpeg" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const after = await sharp(r.photo.bytes).metadata();
    expect(after.format).toBe("jpeg");
    expect(after.exif).toBeUndefined();
    expect(after.icc).toBeUndefined();
    const text = Buffer.from(r.photo.bytes).toString("latin1");
    for (const needle of ["Exif", "SecretCam", "GPS", "X100"]) expect(text, needle).not.toContain(needle);
    expect(r.photo.mimeType).toBe("image/jpeg");
  });

  it("按 EXIF 方向转正，转正后不再带方向标记", async () => {
    // 方向 6：显示时要顺时针转 90 度。sharp 的 withExif 会把方向写回 1，要用 withMetadata 设。
    const input = new Uint8Array(await sharp({ create: { width: 64, height: 48, channels: 3, background: "#c87828" } }).jpeg().withMetadata({ orientation: 6 }).toBuffer());
    expect((await sharp(input).metadata()).orientation).toBe(6);
    const r = await sanitizePhoto({ bytes: input, mimeType: "image/jpeg" });
    expect(r.ok && [r.width, r.height]).toEqual([48, 64]);
    if (r.ok) expect((await sharp(r.photo.bytes).metadata()).orientation).toBeUndefined();
  });

  it(`长边缩到 ${MAX_LONG_EDGE} 以内，小图不放大`, async () => {
    const big = new Uint8Array(await sharp({ create: { width: 2800, height: 2100, channels: 3, background: "#888" } }).jpeg().toBuffer());
    const r = await sanitizePhoto({ bytes: big, mimeType: "image/jpeg" });
    expect(r.ok && [r.width, r.height]).toEqual([1280, 960]);
    const small = await sanitizePhoto({ bytes: await jpegWithGps(100, 80), mimeType: "image/jpeg" });
    expect(small.ok && [small.width, small.height]).toEqual([100, 80]);
  });

  it("带透明通道的 PNG 转成不透明 JPEG（铺白底）", async () => {
    const png = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer());
    const r = await sanitizePhoto({ bytes: png, mimeType: "image/png" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const { data, info } = await sharp(r.photo.bytes).raw().toBuffer({ resolveWithObject: true });
    expect(info.channels).toBe(3);
    expect(data[0]).toBeGreaterThan(240); // 透明处是白色
  });

  it("超过像素上限（解压炸弹）：拒绝，不解码", async () => {
    const side = Math.ceil(Math.sqrt(MAX_INPUT_PIXELS)) + 10;
    const bomb = new Uint8Array(await sharp({ create: { width: side, height: side, channels: 3, background: "#000" } }).jpeg({ quality: 1 }).toBuffer());
    expect(bomb.byteLength).toBeLessThan(2 * 1024 * 1024); // 小文件，巨大画面
    const r = await sanitizePhoto({ bytes: bomb, mimeType: "image/jpeg" });
    expect(r).toEqual({ ok: false, failure: "too_many_pixels" });
  });

  it("隔行扫描或 16 位的 PNG：拒绝，不解码（几百 KB 就能占上百 MB 内存）", async () => {
    const make = (space: "srgb" | "rgb16", progressive: boolean) =>
      sharp({ create: { width: 64, height: 48, channels: 4, background: "#c87828" } }).toColourspace(space).png({ progressive }).toBuffer();
    for (const [space, interlaced] of [["srgb", true], ["rgb16", false], ["rgb16", true]] as const) {
      const bytes = new Uint8Array(await make(space, interlaced));
      const head = await sharp(bytes).metadata();
      expect([head.depth, head.isProgressive]).toEqual([space === "rgb16" ? "ushort" : "uchar", interlaced]);
      expect(await sanitizePhoto({ bytes, mimeType: "image/png" })).toEqual({ ok: false, failure: "unsupported_encoding" });
    }
    expect((await sanitizePhoto({ bytes: new Uint8Array(await make("srgb", false)), mimeType: "image/png" })).ok).toBe(true);
    // 渐进式 JPEG 很常见，照收
    const jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#c87828" } }).jpeg({ progressive: true }).toBuffer();
    expect((await sharp(jpeg).metadata()).isProgressive).toBe(true);
    expect((await sanitizePhoto({ bytes: new Uint8Array(jpeg), mimeType: "image/jpeg" })).ok).toBe(true);
  });

  it("不是图片、被截断：无法解码", async () => {
    expect(await sanitizePhoto({ bytes: new TextEncoder().encode("<html>not an image</html>"), mimeType: "image/png" })).toEqual({ ok: false, failure: "undecodable" });
    expect(await sanitizePhoto({ bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]), mimeType: "image/jpeg" })).toEqual({ ok: false, failure: "undecodable" });
  });

  it("全程在内存里：处理前后临时目录与工作目录没有新增图片文件", async () => {
    const dirs = [tmpdir(), process.cwd()];
    const before = dirs.map(imageFiles);
    await sanitizePhoto({ bytes: await jpegWithGps(), mimeType: "image/jpeg" });
    expect(dirs.map(imageFiles)).toEqual(before);
  });
});

describe("照片处理：接进 createVisionAdapter", () => {
  const spec = catSpec();

  it("发给模型的是处理后的 JPEG（没有元数据），不是原始字节", async () => {
    const input = await jpegWithGps();
    const model = createScriptedModel({ handler: route(GOOD_INSPECT, extractAnswer(spec)) });
    const adapter = createVisionAdapter({ model, clock });
    const f = await adapter.analyze("cat", { bytes: input, mimeType: "image/jpeg" });
    expect(f.status).toBe("ok");
    expect(model.calls.length).toBe(2);
    for (const call of model.calls) {
      const part = (call.messages[1].content as { type: string; dataUrl?: string }[]).find((p) => p.type === "image")!;
      const b64 = part.dataUrl!.replace(/^data:image\/jpeg;base64,/, "");
      expect(part.dataUrl!.startsWith("data:image/jpeg;base64,")).toBe(true);
      const sent = Buffer.from(b64, "base64");
      expect(sent.equals(Buffer.from(input))).toBe(false);
      expect(sent.toString("latin1")).not.toContain("SecretCam");
      expect((await sharp(sent).metadata()).exif).toBeUndefined();
    }
  });

  it("解码失败或像素超限：unreadable，不调用模型", async () => {
    const model = createScriptedModel({ handler: route(GOOD_INSPECT, extractAnswer(spec)) });
    const adapter = createVisionAdapter({ model, clock });
    const f = await adapter.analyze("cat", { bytes: new TextEncoder().encode("garbage"), mimeType: "image/png" });
    expect(f).toMatchObject({ status: "rejected", features: [] });
    expect(f.quality?.reasons).toEqual(["unreadable"]);
    expect(model.calls).toHaveLength(0);
  });

  it("返回值里没有任何图片字节，日志脱敏会抹掉 data URL", async () => {
    const input = await jpegWithGps();
    const model = createScriptedModel({ handler: route(GOOD_INSPECT, extractAnswer(spec)) });
    const f = await createVisionAdapter({ model, clock }).analyze("cat", { bytes: input, mimeType: "image/jpeg" });
    expect(JSON.stringify(f)).not.toContain(Buffer.from(input).toString("base64").slice(0, 40));
    const part = (model.calls[0].messages[1].content as { type: string; dataUrl?: string }[]).find((p) => p.type === "image")!;
    const logged = JSON.stringify(redact({ event: "model.request", url: part.dataUrl, req: model.calls[0] }));
    expect(logged).not.toContain("base64,/9j/");
    expect(logged).toContain("已脱敏");
  });
});
