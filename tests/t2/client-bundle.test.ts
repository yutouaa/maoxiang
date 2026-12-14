import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 输入页的客户端代码不能带上 zod（契约的校验器约 130 KB，输入页只发请求、做表单校验，用不上）。
 * 做法：从输入页的客户端入口出发，顺着「会留在打包产物里的 import」往下爬，看会不会爬到 zod。
 * 类型导入（import type、整行都是 type 的具名导入）编译后会被擦掉，不算。
 * 以后在输入页的代码里新加 `from "@/lib/contracts"` 这样的值导入，这里会红，并指出是哪条路径。
 */

const ROOT = process.cwd();
const EXTENSIONS = [".ts", ".tsx", "/index.ts", "/index.tsx"];

function resolveLocal(spec: string, from: string): string | null {
  const base = spec.startsWith("@/") ? path.join(ROOT, spec.slice(2)) : path.resolve(path.dirname(from), spec);
  for (const ext of ["", ...EXTENSIONS]) {
    const file = base + ext;
    if (existsSync(file) && /\.(ts|tsx)$/.test(file)) return file;
  }
  return null;
}

/** 取出文件里会留在产物里的 import / export-from 的模块名 */
function valueImports(source: string): string[] {
  const specs: string[] = [];
  const pattern = /^\s*(import|export)\s+(type\s+)?([^;]*?)\s*from\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']/gms;
  for (const m of source.matchAll(pattern)) {
    if (m[5]) {
      specs.push(m[5]); // import "x"（只为副作用）
      continue;
    }
    if (m[2]) continue; // import type / export type
    const clause = m[3];
    const named = /\{([^}]*)\}/.exec(clause);
    const hasDefaultOrNamespace = /^\s*(\*|[A-Za-z_$])/.test(clause);
    if (named && !hasDefaultOrNamespace) {
      const items = named[1].split(",").map((s) => s.trim()).filter(Boolean);
      if (items.length > 0 && items.every((s) => s.startsWith("type "))) continue;
    }
    specs.push(m[4]);
  }
  return specs;
}

/** 从入口爬，返回第一条通到 zod 的路径；没有就返回 null */
function findPathToZod(entry: string): string[] | null {
  const seen = new Set<string>();
  const walk = (file: string, trail: string[]): string[] | null => {
    if (seen.has(file)) return null;
    seen.add(file);
    const here = [...trail, path.relative(ROOT, file).replaceAll("\\", "/")];
    for (const spec of valueImports(readFileSync(file, "utf8"))) {
      if (spec === "zod" || spec.startsWith("zod/")) return [...here, "zod"];
      if (!spec.startsWith("@/") && !spec.startsWith(".")) continue; // react、next 等第三方包
      const next = resolveLocal(spec, file);
      if (!next) continue;
      const found = walk(next, here);
      if (found) return found;
    }
    return null;
  };
  return walk(path.join(ROOT, entry), []);
}

describe("输入页的客户端代码不带 zod", () => {
  for (const entry of ["components/input/InputForm.tsx", "components/input/PhotoPicker.tsx", "components/input/DateSelects.tsx"]) {
    it(`${entry} 的值导入链上没有 zod`, () => {
      expect(findPathToZod(entry), "输入页不该用到校验器；类型用 import type，常量从 @/lib/contracts/api-paths、pet-limits 取").toBeNull();
    });
  }

  it("探测本身可用：结果页要逐行校验事件流，应当能爬到 zod（只经过 api/stream）", () => {
    const found = findPathToZod("components/result/ResultView.tsx");
    expect(found).not.toBeNull();
    expect(found).toContain("components/api/stream.ts");
  });

  it("探测能识别经 barrel 引入的情况", () => {
    // 契约总入口（barrel）一定会带上校验器：把它当入口，必须爬得到
    expect(findPathToZod("lib/contracts/index.ts")).not.toBeNull();
  });

  it("不依赖 zod 的两个契约模块保持干净", () => {
    for (const file of ["lib/contracts/api-paths.ts", "lib/contracts/pet-limits.ts", "components/api/client.ts"]) {
      expect(findPathToZod(file), file).toBeNull();
    }
  });
});
