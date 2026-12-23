import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseVocab } from "@/components/result/vocab-parse";

describe("parseVocab", () => {
  it("格式不认识时返回 null，编辑功能随之关闭", () => {
    expect(parseVocab(null)).toBeNull();
    expect(parseVocab({ features: "x" })).toBeNull();
    expect(parseVocab({ features: [{ id: "毛色" }] })).toBeNull();
  });

  it("只把照片可观察（是、部分）的特征标为可改；many 表示多选", () => {
    const v = parseVocab({
      features: [
        { id: "a", photo_observable: "是", cardinality: "one", atoms: [{ id: "x" }] },
        { id: "b", photo_observable: "部分", cardinality: "many", atoms: [{ id: "y" }] },
        { id: "c", photo_observable: "否", cardinality: "one", atoms: [{ id: "z" }] },
      ],
    })!;
    expect(v.residual).toBe("其他");
    expect(v.features.map((f) => [f.id, f.observable, f.many])).toEqual([
      ["a", true, false],
      ["b", true, true],
      ["c", false, false],
    ]);
  });
});

// T5 的词表合并进来之后，用真实文件再核一遍：解析得出、可改的特征都有取值、取值不重复
const realFile = path.join(process.cwd(), "species", "cat", "features.json");
describe.skipIf(!existsSync(realFile))("真实特征词表（species/cat/features.json）", () => {
  const load = () => parseVocab(JSON.parse(readFileSync(realFile, "utf8")));

  it("能解析，且至少有毛色、眼色两个可改特征", () => {
    const vocab = load();
    expect(vocab).not.toBeNull();
    const editable = vocab!.features.filter((f) => f.observable).map((f) => f.id);
    expect(editable).toContain("毛色");
    expect(editable).toContain("眼色");
  });

  it("可改的特征都有取值，且取值互不重复", () => {
    for (const f of load()!.features.filter((x) => x.observable)) {
      expect(f.atoms.length, `${f.id} 没有取值`).toBeGreaterThan(0);
      const ids = f.atoms.map((a) => a.id);
      expect(new Set(ids).size, `${f.id} 有重复取值`).toBe(ids.length);
    }
  });
});
