import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 输入页与结果页首载的客户端代码不能带上 zod（契约的校验器约 130 KB，输入页只发请求、做表单校验，用不上；
 * 结果页只在点「生成解读」时才要校验事件流，那一份是动态 import）。
 * 做法：从客户端入口出发，顺着「会留在打包产物里的 import」往下爬，看会不会爬到 zod。
 * 类型导入（import type、整行都是 type 的具名导入）编译后会被擦掉，不算；`await import()` 是动态依赖，也不算（正则只认行首的 import / export）。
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

/** 浏览器里绝不该出现的服务端依赖：Better Auth、node 内置模块（node:sqlite 等） */
const isServerOnly = (spec: string) => spec === "better-auth" || spec.startsWith("better-auth/") || spec.startsWith("node:");

/** 从入口爬，返回第一条通到 zod 的路径（传 isBad 则换成别的目标）；没有就返回 null */
function findPathToZod(entry: string, isBad: (spec: string) => boolean = (spec) => spec === "zod" || spec.startsWith("zod/")): string[] | null {
  const seen = new Set<string>();
  const walk = (file: string, trail: string[]): string[] | null => {
    if (seen.has(file)) return null;
    seen.add(file);
    const here = [...trail, path.relative(ROOT, file).replaceAll("\\", "/")];
    for (const spec of valueImports(readFileSync(file, "utf8"))) {
      if (isBad(spec)) return [...here, spec];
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

  it("探测本身可用：逐行校验事件流的 api/stream 要用 zod，应当能爬到", () => {
    const found = findPathToZod("components/api/stream.ts");
    expect(found).not.toBeNull();
    expect(found).toContain("lib/contracts/events.ts");
  });

  it("结果页首载不带 zod：ResultView 与 vocab 的值导入链上没有 zod（事件流客户端是动态 import，不算静态依赖）", () => {
    // vocab.ts 被 GenerateBar、FeatureChips 按值导入（findAtom）：解析词表要用的 zod 放在 vocab-parse.ts，只给服务端页面用
    for (const entry of ["components/result/ResultView.tsx", "components/result/vocab.ts"]) {
      expect(
        findPathToZod(entry),
        `${entry}：结果页首载不该带 zod。parseVocab 在 components/result/vocab-parse.ts（只给服务端页面用，别从 vocab.ts 重新导出）；事件流用 await import("../api/stream")`,
      ).toBeNull();
    }
  });

  it("zod 只在结果页的动态模块里：vocab-parse（服务端用）和 api/stream（点生成才加载）仍然带它，探测才算数", () => {
    expect(findPathToZod("components/result/vocab-parse.ts")).toEqual(["components/result/vocab-parse.ts", "zod"]);
    // ResultView 确实动态引入了 api/stream，而不是把它删了
    expect(readFileSync(path.join(ROOT, "components/result/ResultView.tsx"), "utf8")).toMatch(/import\(\s*["']\.\.\/api\/stream["']\s*\)/);
  });

  it("探测能识别经 barrel 引入的情况", () => {
    // 契约总入口（barrel）一定会带上校验器：把它当入口，必须爬得到
    expect(findPathToZod("lib/contracts/index.ts")).not.toBeNull();
  });

  it("账号页的客户端代码既不带 zod，也不带 Better Auth 与 node 内置模块", () => {
    const entries = [
      "components/account/AccountView.tsx",
      "components/account/LoginForm.tsx",
      "components/account/LoginDialog.tsx",
      "components/account/SignedIn.tsx",
      "components/account/MyReadings.tsx",
      "components/account/CreditsCard.tsx",
      "components/account/client.ts",
      "components/credits/CreditBalance.tsx",
      "components/credits/ShortageDialog.tsx",
      "components/ui/SiteHeader.tsx",
      "lib/credits/rules.ts",
    ];
    for (const entry of entries) {
      expect(findPathToZod(entry), `${entry}：账号页只从 lib/auth/api-paths、phone 取常量与类型，别引 lib/auth 的总入口`).toBeNull();
      expect(findPathToZod(entry, isServerOnly), `${entry} 引到了只能在服务端用的模块`).toBeNull();
    }
  });

  it("服务端探测可用：lib/auth 的总入口会带上 Better Auth", () => {
    expect(findPathToZod("lib/auth/index.ts", isServerOnly)).not.toBeNull();
  });

  it("不依赖 zod 的两个契约模块保持干净", () => {
    for (const file of ["lib/contracts/api-paths.ts", "lib/contracts/pet-limits.ts", "components/api/client.ts"]) {
      expect(findPathToZod(file), file).toBeNull();
    }
  });
});
