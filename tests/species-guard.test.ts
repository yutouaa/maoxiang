import { describe, expect, it } from "vitest";
import { findSpeciesLiteralProblems, scanSource } from "../scripts/lib/species-literals.mjs";

const hits = (src: string, file = "x.ts"): string[] => scanSource(src, file).map((h: { text: string }) => h.text);

describe("物种字面量守卫：扫描器语义", () => {
  it("命中：汉字、小写与大写单词、驼峰、下划线", () => {
    expect(hits('const x = "猫咪"')).toEqual(["猫咪"]);
    expect(hits('const x = "狗"')).toEqual(["狗"]);
    expect(hits("const cat = 1")).toEqual(["cat"]);
    expect(hits("const catId = 1")).toEqual(["catId"]);
    expect(hits("const isCat = 1")).toEqual(["isCat"]);
    expect(hits("const cat_id = 1")).toEqual(["cat_id"]);
    expect(hits("const DOG_NAME = 1")).toEqual(["DOG_NAME"]);
    expect(hits('const s = "dog"')).toEqual(["dog"]);
    expect(hits("const t = `hello ${x} cat`")).toHaveLength(1);
    expect(hits("const a = <p>猫</p>", "x.tsx")).toEqual(["猫"]);
    expect(hits("const re = /dog/")).toEqual(["/dog/"]);
  });

  it("不误伤：catch、concat、category、dogma、locate、scatter 等", () => {
    for (const ok of ["try {} catch (e) {}", "const a = [].concat([])", "const category = 1", "const dogma = 1", "function locate() {}", "const scatter = 1", "const Catalog = 1", "const CATEGORY = 1", "const educate = 1"]) {
      expect(hits(ok), ok).toEqual([]);
    }
  });

  it("注释里写什么都不查", () => {
    expect(hits("// 猫 cat dog 狗\nconst a = 1; /* cat */")).toEqual([]);
    expect(hits("/** 说明：猫咪 */\nexport const a = 1")).toEqual([]);
  });

  it("给出行列号", () => {
    const [h] = scanSource("const a = 1;\nconst catX = 2;", "x.ts");
    expect(h).toMatchObject({ line: 2, column: 7 });
  });
});

describe("物种字面量守卫：真实仓库", () => {
  it("lib/、app/、components/ 里物种字面量为 0", () => {
    const problems = findSpeciesLiteralProblems(process.cwd());
    expect(problems.map((p: { file: string; line: number; text: string }) => `${p.file}:${p.line} ${p.text}`)).toEqual([]);
  });
});
