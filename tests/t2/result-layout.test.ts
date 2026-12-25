import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.join(process.cwd(), "app", "globals.css"), "utf8");
const view = readFileSync(path.join(process.cwd(), "components", "result", "ResultView.tsx"), "utf8");
const aside = readFileSync(path.join(process.cwd(), "components", "result", "ResultAside.tsx"), "utf8");

/** 取出以 `head` 开头的 @media 块的内容（块内有嵌套花括号，按配对找结尾） */
function mediaBlock(head: string): string {
  const start = css.indexOf(head);
  expect(start, `找不到 ${head}`).toBeGreaterThanOrEqual(0);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(open + 1, i);
  }
  throw new Error(`${head} 没有闭合`);
}

describe("结果页宽屏左栏吸顶", () => {
  const block = mediaBlock("@media (min-width: 64rem)");

  it("只在宽屏（lg，64rem）生效，窄屏单列不吸顶", () => {
    expect(css).toMatch(/\.result-aside\s*\{/);
    // 规则全在 64rem 的媒体查询里：块外不得再出现 .result-aside
    expect(css.replace(block, "")).not.toMatch(/\.result-aside\s*\{/);
  });

  it("吸顶的同时封顶高度并栏内滚动：左栏比视口高，只写 sticky 下半截会够不着", () => {
    expect(block).toMatch(/position:\s*sticky/);
    expect(block).toMatch(/align-self:\s*start/); // 不然网格默认拉伸，吸顶没有可动空间
    expect(block).toMatch(/top:\s*5\.5rem/);
    expect(block).toMatch(/max-height:\s*calc\(100svh\s*-\s*[\d.]+rem\)/);
    expect(block).toMatch(/overflow-y:\s*auto/);
  });

  it("平板横放（没有悬停的触屏）不封顶、不在栏里滚：手指在栏里滑会和整页的滚动打架", () => {
    const touch = block.slice(block.indexOf("@media (hover: none)"));
    expect(touch).toMatch(/max-height:\s*none/);
    expect(touch).toMatch(/overflow:\s*visible/);
    expect(touch).toMatch(/top:\s*auto/);
    expect(touch).toMatch(/bottom:\s*[\d.]+rem/);
    expect(touch).toMatch(/align-self:\s*end/); // 吸底要从格子的下沿往上推，不然没有可动空间
  });

  it("结果页的左栏用了这个类，且与两栏网格的 lg 断点一致", () => {
    expect(aside).toMatch(/className="result-aside\b/);
    expect(view).toContain("<ResultAside");
    expect(view).toContain("lg:grid-cols-[5fr_6fr]");
  });
});
