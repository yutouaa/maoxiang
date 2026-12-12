import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.join(process.cwd(), "app", "globals.css"), "utf8");

/** 取出 @media (prefers-reduced-motion: reduce) 块的内容（块内有嵌套花括号，按配对找结尾） */
function reducedMotionBlock(): string {
  const start = css.indexOf("@media (prefers-reduced-motion: reduce)");
  expect(start, "找不到减少动效的媒体查询").toBeGreaterThanOrEqual(0);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(open + 1, i);
  }
  throw new Error("减少动效的媒体查询没有闭合");
}

describe("动效样式", () => {
  const block = reducedMotionBlock();

  it("减少动效时，所有动画与过渡收成瞬间完成", () => {
    expect(block).toMatch(/\*\s*,\s*\*::before\s*,\s*\*::after/);
    expect(block).toMatch(/animation-duration:\s*0\.001ms\s*!important/);
    expect(block).toMatch(/animation-iteration-count:\s*1\s*!important/);
    expect(block).toMatch(/transition-duration:\s*0\.001ms\s*!important/);
  });

  it("滚动驱动的动画与时长无关，缩短时长关不掉，必须单独关掉", () => {
    for (const sel of [".scroll-reveal", ".site-header", ".marquee__track", ".foil-text"]) expect(block).toContain(sel);
    expect(block).toMatch(/animation:\s*none\s*!important/);
  });

  it("页面切换的伪元素 * 选不到，减少动效时要单独关掉", () => {
    expect(block).toMatch(/::view-transition-old\(\*\)/);
    expect(block).toMatch(/::view-transition-new\(\*\)/);
  });

  it("用到滚动驱动动画的地方都包在 @supports 里，不支持的浏览器直接显示内容", () => {
    expect(css).toMatch(/@supports \(animation-timeline: view\(\)\)\s*\{\s*\.scroll-reveal/);
    expect(css).toMatch(/@supports \(animation-timeline: scroll\(\)\)\s*\{\s*\.site-header/);
  });

  it("宽页面：.wide-page 出现时页头、正文、页脚一起放宽，且写在 @layer 之外才压得过 max-w-2xl", () => {
    const rule = css.match(/body:has\(\.wide-page\)[^{]*\{[^}]*max-width:\s*64rem/);
    expect(rule, "找不到 .wide-page 的放宽规则").not.toBeNull();
    for (const part of ["main", ".site-header > div", "footer"]) expect(rule![0]).toContain(part);
    expect(css.slice(0, css.indexOf("body:has(.wide-page)"))).not.toMatch(/@layer\s+[\w-]+\s*\{(?:(?!\n\})[\s\S])*$/);
  });

  it("整站只有一条缓动曲线与三档时长，写在主题变量里", () => {
    expect(css).toMatch(/--ease-ink:\s*cubic-bezier\(0\.16,\s*1,\s*0\.3,\s*1\)/);
    for (const v of ["--dur-fast", "--dur-base", "--dur-slow"]) expect(css).toContain(`${v}:`);
  });
});
