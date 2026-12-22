import type { CSSProperties } from "react";

/**
 * 飘在首屏两侧天上的字：天干地支，与物种无关。只在宽屏显示（见 globals.css 的 .drift-glyph）：
 * 窄屏两侧没有空白，字会压在标题上。位置、字号、周期各异，错开节奏。
 */
const GLYPHS: Array<{ ch: string; x: string; y: string; s: string; d: string; delay: string }> = [
  { ch: "甲", x: "9%", y: "12%", s: "3.2rem", d: "12s", delay: "0s" },
  { ch: "寅", x: "17%", y: "33%", s: "2.1rem", d: "11.5s", delay: "3.2s" },
  { ch: "己", x: "5%", y: "44%", s: "2.6rem", d: "12.5s", delay: "2.4s" },
  { ch: "子", x: "86%", y: "10%", s: "2.6rem", d: "10.5s", delay: "1.8s" },
  { ch: "丙", x: "78%", y: "28%", s: "3.4rem", d: "13s", delay: "0.6s" },
  { ch: "辛", x: "92%", y: "38%", s: "2.2rem", d: "11s", delay: "4.4s" },
];

export default function DriftGlyphs() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      {GLYPHS.map((g) => (
        <span key={g.ch} className="drift-glyph" style={{ "--x": g.x, "--y": g.y, "--s": g.s, "--d": g.d, "--delay": g.delay } as CSSProperties}>
          {g.ch}
        </span>
      ))}
    </div>
  );
}
