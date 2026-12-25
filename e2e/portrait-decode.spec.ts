import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

// 透明度重打包过的图（scripts/art/repack-alpha.mjs，ALPH 块是单独装回去的 VP8L 流）：每个浏览器引擎都要解得出来，
// 尺寸与登记的一致，并且真带透明（有全透明也有全不透明的像素）。WebKit 在 CI 的 e2e-webkit 里跑。
const portraits = JSON.parse(fs.readFileSync(path.join(process.cwd(), "species", "cat", "portraits.json"), "utf8")) as {
  photos: Record<string, { src: string; width: number; height: number }>;
};
const repacked = [
  ...Object.values(portraits.photos).filter((p) => p.src.endsWith("-v2.webp")),
  { src: "/art/foreground-v2.webp", width: 1040, height: 290 },
];

test("重打包过透明度的图能解码：尺寸对得上，透明度有层次", async ({ page }) => {
  expect(repacked.length).toBeGreaterThanOrEqual(16);
  await page.goto("/");
  const results = await page.evaluate(async (list) => {
    const out: { src: string; w: number; h: number; clear: number; solid: number }[] = [];
    for (const item of list) {
      const img = new Image();
      img.src = item.src;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let clear = 0;
      let solid = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] === 0) clear++;
        else if (data[i] === 255) solid++;
      }
      const total = data.length / 4;
      out.push({ src: item.src, w: img.naturalWidth, h: img.naturalHeight, clear: clear / total, solid: solid / total });
    }
    return out;
  }, repacked);

  for (const item of repacked) {
    const got = results.find((r) => r.src === item.src);
    expect(got, item.src).toBeTruthy();
    expect([got!.w, got!.h], item.src).toEqual([item.width, item.height]);
    expect(got!.clear, `${item.src} 应有透明的像素`).toBeGreaterThan(0.05);
    expect(got!.solid, `${item.src} 应有不透明的像素`).toBeGreaterThan(0.05);
  }
});
