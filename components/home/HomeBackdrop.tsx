import type { CSSProperties } from "react";

/** 飘在背景里的字：十天干与十二地支，与物种无关。位置、字号、周期各异，错开节奏 */
const GLYPHS: Array<{ ch: string; x: string; y: string; s: string; d: string; delay: string; peak?: string }> = [
  { ch: "甲", x: "7%", y: "14%", s: "3.4rem", d: "12s", delay: "0s" },
  { ch: "子", x: "86%", y: "10%", s: "2.6rem", d: "10.5s", delay: "1.8s" },
  { ch: "寅", x: "18%", y: "46%", s: "2.2rem", d: "11.5s", delay: "3.2s" },
  { ch: "丙", x: "74%", y: "38%", s: "3.8rem", d: "13s", delay: "0.6s", peak: "0.12" },
  { ch: "卯", x: "92%", y: "62%", s: "2.4rem", d: "9.5s", delay: "4.4s" },
  { ch: "己", x: "4%", y: "70%", s: "2.8rem", d: "12.5s", delay: "2.4s" },
  { ch: "午", x: "46%", y: "8%", s: "2rem", d: "10s", delay: "5.2s", peak: "0.12" },
  { ch: "辛", x: "62%", y: "74%", s: "3rem", d: "11s", delay: "1.2s" },
  { ch: "戌", x: "30%", y: "82%", s: "2.2rem", d: "9s", delay: "6s" },
  { ch: "癸", x: "80%", y: "86%", s: "2.6rem", d: "12s", delay: "3.6s" },
];

/** 山的剪影：三层，由远及近，起伏的节奏各不相同 */
const HILLS: Array<{ path: string; fill: string; d: string; amp: string; bottom: string; h: string }> = [
  {
    path: "M0,170 C120,120 230,150 350,110 C480,66 560,128 700,98 C840,68 960,120 1080,90 C1140,76 1170,84 1200,92 L1200,260 L0,260 Z",
    fill: "url(#hill-far)",
    d: "14s",
    amp: "6px",
    bottom: "14vh",
    h: "34vh",
  },
  {
    path: "M0,150 C140,196 250,92 400,140 C540,186 640,84 800,126 C940,162 1040,96 1200,134 L1200,260 L0,260 Z",
    fill: "url(#hill-mid)",
    d: "11s",
    amp: "9px",
    bottom: "6vh",
    h: "32vh",
  },
  {
    path: "M0,176 C160,130 260,198 420,160 C560,128 680,200 840,168 C980,140 1090,186 1200,150 L1200,260 L0,260 Z",
    fill: "url(#hill-near)",
    d: "9s",
    amp: "12px",
    bottom: "0",
    h: "28vh",
  },
];

/**
 * 首页氛围层：固定在视口里的远山与飘字，纯装饰（aria-hidden，不拦截点击）。
 * 只动 transform 与 opacity；「减少动效」时由 globals.css 一并关掉。
 */
export default function HomeBackdrop() {
  return (
    <div aria-hidden="true" className="home-backdrop">
      {HILLS.map((h, i) => (
        <svg
          key={i}
          className="ink-hill"
          viewBox="0 0 1200 260"
          preserveAspectRatio="none"
          style={{ "--d": h.d, "--amp": h.amp, bottom: h.bottom, height: h.h } as CSSProperties}
        >
          <path d={h.path} fill={h.fill} />
        </svg>
      ))}
      <svg width="0" height="0" className="absolute">
        <defs>
          <linearGradient id="hill-far" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#c3a265" stopOpacity="0.12" />
            <stop offset="1" stopColor="#c3a265" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="hill-mid" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#b4402a" stopOpacity="0.14" />
            <stop offset="1" stopColor="#b4402a" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="hill-near" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#c3a265" stopOpacity="0.1" />
            <stop offset="1" stopColor="#c3a265" stopOpacity="0" />
          </linearGradient>
        </defs>
      </svg>
      {GLYPHS.map((g) => (
        <span
          key={g.ch}
          className="drift-glyph"
          style={{ "--x": g.x, "--y": g.y, "--s": g.s, "--d": g.d, "--delay": g.delay, "--peak": g.peak } as CSSProperties}
        >
          {g.ch}
        </span>
      ))}
    </div>
  );
}
