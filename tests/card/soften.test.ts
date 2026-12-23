// 照片柔化：只改抠出来的那部分，边缘收软、下缘略淡，透明处保持透明。
import { expect, test } from "vitest";
import { blurPlane, softenPet } from "@/lib/card/soften";

const SIZE = 80;

function solid(rgba: [number, number, number, number], inside: (x: number, y: number) => boolean) {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) if (inside(x, y)) data.set(rgba, (y * SIZE + x) * 4);
  return { data, width: SIZE, height: SIZE };
}

const square = (x: number, y: number) => x >= 16 && x < 64 && y >= 16 && y < 64;
const behind = () => solid([250, 240, 230, 255], () => true);
const alphaAt = (p: { data: Uint8ClampedArray | Uint8Array }, x: number, y: number) => p.data[(y * SIZE + x) * 4 + 3];
const redAt = (p: { data: Uint8ClampedArray | Uint8Array }, x: number, y: number) => p.data[(y * SIZE + x) * 4];

test("中间不透明，边上变淡并透进底色，外面仍然透明", () => {
  const pet = solid([20, 20, 20, 255], square);
  softenPet(pet, behind(), { feather: 9 });
  expect(alphaAt(pet, 40, 40)).toBe(255);
  expect(alphaAt(pet, 16, 40)).toBeLessThan(200);
  expect(alphaAt(pet, 16, 40)).toBeGreaterThan(0);
  expect(redAt(pet, 16, 40)).toBeGreaterThan(redAt(pet, 40, 40));
  expect(alphaAt(pet, 8, 40)).toBe(0);
});

test("下缘渐隐只淡到设定的程度", () => {
  const pet = solid([20, 20, 20, 255], square);
  softenPet(pet, behind(), { feather: 9, fade: { from: 36, to: 52, floor: 0.7 } });
  expect(alphaAt(pet, 40, 30)).toBe(255);
  expect(alphaAt(pet, 40, 54)).toBe(Math.round(255 * 0.7));
});

test("底图尺寸对不上时报错", () => {
  const pet = solid([0, 0, 0, 255], square);
  expect(() => softenPet(pet, { data: new Uint8ClampedArray(4), width: 1, height: 1 })).toThrow();
});

test("模糊保持总量（远离边界时）", () => {
  const plane = new Float32Array(SIZE * SIZE);
  plane[40 * SIZE + 40] = 1000;
  const out = blurPlane(plane, SIZE, SIZE, 3);
  expect(out.reduce((a, b) => a + b, 0)).toBeCloseTo(1000, 0);
});
