import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// 验收 6：文字对比度达 AA。色值直接从 app/theme.css 读，改色就会触发这里。
const theme = readFileSync(path.join(process.cwd(), "app", "theme.css"), "utf8");
const globals = readFileSync(path.join(process.cwd(), "app", "globals.css"), "utf8");

/** 取出某个选择器的声明块（主题文件里这几个块都没有嵌套） */
function block(selector: string): string {
  const start = theme.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`theme.css 里没有 ${selector}`);
  return theme.slice(start, theme.indexOf("\n}", start));
}

/** 三种底：页面默认、深色块（.on-deep）、深色块里再翻回来的纸（.on-paper） */
const SCOPES = { 页面: block("@theme"), 深色块: block(".on-deep"), 纸面: block(".on-paper") };

function token(css: string, name: string): string {
  const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!m) throw new Error(`theme.css 里没有 --${name}`);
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
const TEXT = ["paper", "paper-dim", "gold", "cinnabar-text"];

describe("主题对比度（WCAG AA，普通文字 ≥ 4.5:1）", () => {
  for (const [scope, css] of Object.entries(SCOPES)) {
    for (const fg of TEXT) {
      for (const bg of BACKGROUNDS) {
        it(`${scope}：${fg} 在 ${bg} 上`, () => {
          expect(contrast(token(css, `color-${fg}`), token(css, `color-${bg}`))).toBeGreaterThanOrEqual(4.5);
        });
      }
    }
  }

  it("纸面与页面默认是同一套值：深色块里翻回来的纸不会和页面两样", () => {
    for (const name of [...BACKGROUNDS, ...TEXT]) expect(token(SCOPES.纸面, `color-${name}`)).toBe(token(SCOPES.页面, `color-${name}`));
  });

  it("主按钮、日柱牌：字在平时与悬停、渐变的两端上", () => {
    for (const [ink, ends] of [
      ["action-ink", ["action", "action-hover"]],
      ["self-ink", ["self-from", "self-to"]],
    ] as const) {
      for (const bg of ends) expect(contrast(token(theme, ink), token(theme, bg)), `${ink} / ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("深色块上的大标题、印章里的字", () => {
    expect(contrast(token(theme, "title-on-deep"), token(SCOPES.页面, "color-deep"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token(SCOPES.页面, "color-seal-ink"), token(SCOPES.页面, "color-cinnabar"))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("颜色只写在 theme.css 里", () => {
  it("globals.css 不写死色值（遮罩用的 #000 除外），换配色只改一个文件", () => {
    const code = globals.replace(/\/\*[\s\S]*?\*\//g, "").replace(/mask-image:[^;]*;/g, "").replace(/url\("data:[^"]*"\)/g, "");
    expect(code.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g) ?? []).toEqual([]);
  });
});
