import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadCopy } from "@/components/copy/load";
import { pickResultCopy } from "@/components/result/result-copy";
import { Button } from "@/components/ui/Button";

/** 性能相关的约定：缓存头、结果页文案体积、主按钮扫光的门控。每一条背后的数字见 docs/frontend.md「加载顺序与缓存」 */

const read = (...parts: string[]) => readFileSync(path.join(process.cwd(), ...parts), "utf8");

/** next.config.ts 在模块顶层按 NODE_ENV 决定要不要带缓存头，所以每次按指定环境重新加载 */
async function headersFor(env: "production" | "development") {
  vi.stubEnv("NODE_ENV", env);
  vi.resetModules();
  const { default: nextConfig } = await import("../../next.config");
  return nextConfig.headers!();
}

describe("静态图缓存头（next.config.ts）", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("/art、/pets、/icon.svg：一天内不核对，过期后先用旧的并后台核对", async () => {
    const rules = await headersFor("production");
    for (const source of ["/art/:path*", "/pets/:path*", "/icon.svg"]) {
      const rule = rules.find((r) => r.source === source);
      expect(rule, source).toBeDefined();
      expect(rule!.headers).toEqual([{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }]);
    }
  });

  it("没有把不带哈希的文件写成 immutable；带版本目录的抠图运行时仍是 immutable，CSP 仍盖全站", async () => {
    const rules = await headersFor("production");
    for (const source of ["/art/:path*", "/pets/:path*", "/icon.svg"]) {
      expect(JSON.stringify(rules.find((r) => r.source === source))).not.toContain("immutable");
    }
    expect(JSON.stringify(rules.find((r) => r.source === "/pet-cutout/:path*"))).toContain("immutable");
    expect(JSON.stringify(rules.find((r) => r.source === "/:path*"))).toContain("Content-Security-Policy");
  });

  it("开发时不带：改了图要立刻看到", async () => {
    const rules = await headersFor("development");
    for (const source of ["/art/:path*", "/pets/:path*", "/icon.svg"]) {
      expect(rules.find((r) => r.source === source), source).toBeUndefined();
    }
  });
});

describe("结果页只收用得到的文案", () => {
  const copy = loadCopy("cat")!;

  it("pickResultCopy：result、pet、input.photo、input.photoErrors，其余块（home、info、lore、input 其余）不传", () => {
    const picked = pickResultCopy(copy);
    expect(Object.keys(picked).sort()).toEqual(["input", "pet", "result"]);
    expect(Object.keys(picked.input).sort()).toEqual(["photo", "photoErrors"]);
    expect(picked.result).toBe(copy.result);
    expect(JSON.stringify(picked).length).toBeLessThan(JSON.stringify(copy).length * 0.7);
  });
});

describe("主按钮扫光的门控（SheenGate）", () => {
  const html = (node: React.ReactElement) => renderToStaticMarkup(node);

  it("带 sheen 的按钮多挂一个看不见的标记，没有 sheen 的按钮什么都不多", () => {
    const on = html(<Button sheen>起盘</Button>);
    expect(on).toContain('data-sheen="idle"');
    expect(on).toMatch(/<span hidden(="")?><\/span>/);
    const off = html(<Button>起盘</Button>);
    expect(off).not.toContain("data-sheen");
    expect(off).not.toContain("hidden");
  });

  it("Button.tsx 仍是服务端兼容组件（首页、404、错误页在服务端组件里用它）；只有 SheenGate 是客户端组件", () => {
    expect(read("components/ui/Button.tsx")).not.toMatch(/^\s*["']use client["']/m);
    expect(read("components/ui/SheenGate.tsx")).toMatch(/^"use client"/);
  });

  it("样式：没有 data-in-view 就暂停，且写在那条 animation 简写之后（简写会把 play-state 重置，同优先级后写的赢）", () => {
    const css = read("app/globals.css");
    const run = css.indexOf('.btn-primary[data-sheen="idle"]:not(:disabled)::after');
    const pause = css.indexOf('.btn-primary[data-sheen="idle"]:not([data-in-view])::after');
    expect(run).toBeGreaterThan(0);
    expect(pause).toBeGreaterThan(run);
    expect(css.slice(pause, css.indexOf("}", pause))).toContain("animation-play-state: paused");
  });
});
