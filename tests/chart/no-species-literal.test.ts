import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// 总则 5：lib/ 里不写物种字面量。T1 的全局守卫落地前，先在本目录自守。
describe("lib/chart 不含物种字面量", () => {
  const dir = path.join(process.cwd(), "lib", "chart");
  const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));

  it("至少扫描到引擎的全部源文件", () => {
    expect(files.length).toBeGreaterThanOrEqual(10);
  });

  for (const file of files) {
    it(file, () => {
      const text = readFileSync(path.join(dir, file), "utf8");
      expect(text.match(/猫|狗|\bcats?\b|\bdogs?\b/gi)).toBeNull();
    });
  }
});
