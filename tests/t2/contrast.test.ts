import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// 验收 6：文字对比度达 AA。色值直接从 globals.css 的 @theme 读，改色就会触发这里。
const css = readFileSync(path.join(process.cwd(), "app", "globals.css"), "utf8");

function token(name: string): string {
  const m = new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!m) throw new Error(`globals.css 里没有 --color-${name}`);
  return m[1];
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const BACKGROUNDS = ["ink", "ink-2", "ink-3"];
const TEXT_ON_DARK = ["paper", "paper-dim", "gold", "cinnabar-text"];

describe("主题对比度（WCAG AA，普通文字 ≥ 4.5:1）", () => {
  for (const fg of TEXT_ON_DARK) {
    for (const bg of BACKGROUNDS) {
      it(`${fg} 在 ${bg} 上`, () => {
        expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
  it("按钮：印泥色字在朱砂底、深朱砂底上", () => {
    expect(contrast(token("seal-ink"), token("cinnabar"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token("seal-ink"), token("cinnabar-deep"))).toBeGreaterThanOrEqual(4.5);
  });
});
