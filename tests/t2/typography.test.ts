import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** 版式的规矩（docs/frontend.md「版式」）：字号、行高、字距只从 app/theme.css 的那几档里取 */
const root = process.cwd();
const theme = readFileSync(path.join(root, "app", "theme.css"), "utf8");
const css = readFileSync(path.join(root, "app", "globals.css"), "utf8");
const ROLES = ["tag", "note", "body", "read", "label", "item", "card", "figure", "section", "title"];

const files = ["app", "components"].flatMap((dir) =>
  readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => path.join(dir, f)),
);
/** 验证码六位数字要拉开了看，字距是输入框自己的事 */
const ALLOWED: Record<string, string[]> = { [path.join("components", "account", "LoginForm.tsx")]: ["tracking-[0.5em]"] };

describe("版式", () => {
  it("字号只有这几档，每一档都带着自己的行高；Tailwind 自带的那一套清掉了", () => {
    expect(theme).toMatch(/--text-\*:\s*initial/);
    const sizes = [...theme.matchAll(/--text-([a-z]+):/g)].map((m) => m[1]);
    expect(sizes.sort()).toEqual([...ROLES].sort());
    for (const role of ROLES) expect(theme, role).toMatch(new RegExp(`--text-${role}--line-height:`));
  });

  it("组件里不自己写字号、行高、字距", () => {
    const loose = /(?<![\w-])(?:text-(?:xs|sm|base|lg|\d?xl)\b|text-\[[\d.]+(?:rem|px|em)\]|leading-[\w.[\]-]+|tracking-[\w.[\]-]+)/g;
    const hits = files.flatMap((f) => [...readFileSync(path.join(root, f), "utf8").matchAll(loose)].map((m) => m[0]).filter((c) => !ALLOWED[f]?.includes(c)).map((c) => `${f}: ${c}`));
    expect(hits).toEqual([]);
  });

  it("成段的文字一行不超过 34 个字", () => {
    expect(css).toMatch(/\.measure\s*\{[^}]*max-inline-size:\s*34em/);
    expect(css).toMatch(/\.reading\s*\{[^}]*max-(?:inline-size|width):\s*34em/);
  });
});
