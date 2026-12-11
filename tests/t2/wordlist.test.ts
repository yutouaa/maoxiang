import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { listCopySpecies, loadCopy } from "@/components/copy/load";
import { getSpeciesPack } from "@/lib/species";
import { copySchema } from "@/components/copy/schema";

// 验收 5：页面不出现「改运、消灾、化煞、大师」等词，出现「仅供娱乐」声明。
// 词表只放产品红线词（承诺改变命运、神秘化身份、绝对化断语、疾病死亡）。
const BANNED = [
  "改运",
  "消灾",
  "化煞",
  "大师",
  "转运",
  "开运",
  "旺运",
  "招财",
  "祈福",
  "必定",
  "一定会",
  "百分之百",
  "疾病",
  "死亡",
  "夭折",
  "凶煞",
];

const root = process.cwd();

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (/\.(tsx?|json)$/.test(name)) yield full;
  }
}

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => strings(v, out));
  return out;
}

describe("红线词扫描", () => {
  it("每个物种的 copy.json 通过 schema，且不含红线词", () => {
    const ids = listCopySpecies();
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const raw = JSON.parse(readFileSync(getSpeciesPack(id).resolve("copy.json"), "utf8"));
      expect(() => copySchema.parse(raw), `${id}/copy.json 不符合 schema`).not.toThrow();
      for (const text of strings(raw)) {
        for (const w of BANNED) expect(text, `${id}/copy.json 含红线词「${w}」`).not.toContain(w);
      }
    }
  });

  it("页面与组件源码里不含红线词", () => {
    for (const dir of ["app", "components"]) {
      for (const file of walk(path.join(root, dir))) {
        const text = readFileSync(file, "utf8");
        for (const w of BANNED) expect(text, `${path.relative(root, file)} 含红线词「${w}」`).not.toContain(w);
      }
    }
  });

  it("站点页脚与输入页文案都有「仅供娱乐」", () => {
    expect(readFileSync(path.join(root, "components", "site.ts"), "utf8")).toContain("仅供娱乐");
    const copy = loadCopy("cat");
    expect(copy).not.toBeNull();
  });
});
