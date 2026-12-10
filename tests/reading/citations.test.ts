import { describe, expect, it } from "vitest";
import {
  CitationReplacer,
  assembleSection,
  type CitationSource,
} from "../../lib/reading";

const SRC: CitationSource[] = [
  { id: "maoyuan-maose-061", quote: "纯白而尾独黑者，名雪里拖枪，最吉", book: "猫苑", layer: "相猫经原文" },
  { id: "maocheng-minghao-001", quote: "纯白者，名“一块玉”", book: "猫乘", layer: "引书" },
  { id: "maoyuan-xingxiang-009", quote: "经云：金眼夜明灯", book: "猫苑", layer: "相猫经原文" },
];
const ALLOWED = new Map(SRC.map((s) => [s.id, s]));
const run = (chunks: string[], opts: { used?: Set<string> } = {}) => {
  const r = new CitationReplacer({ allowed: ALLOWED, used: opts.used });
  let out = "";
  for (const c of chunks) out += r.push(c);
  out += r.flush();
  return { out, r };
};
const whole = (text: string) => run([text]).out;

/** 把文本在给定位置切开。 */
const splitAt = (text: string, cuts: number[]): string[] => {
  const pts = [0, ...[...new Set(cuts)].sort((a, b) => a - b), text.length];
  const out: string[] = [];
  for (let i = 0; i + 1 < pts.length; i++) out.push(text.slice(pts[i], pts[i + 1]));
  return out;
};

describe("占位符替换", () => {
  it("编号在允许集里：换成「原文」，逐字取自数据", () => {
    const { out, r } = run(["观其毛色，猫苑云：〔引:maoyuan-maose-061〕。"]);
    expect(out).toBe("观其毛色，猫苑云：「纯白而尾独黑者，名雪里拖枪，最吉」。");
    expect(r.cited.map((c) => c.id)).toEqual(["maoyuan-maose-061"]);
    expect(r.dropped).toEqual([]);
  });

  it("引文含弯引号也原样放进「」", () => {
    expect(whole("〔引:maocheng-minghao-001〕")).toBe("「纯白者，名“一块玉”」");
  });

  it("全角冒号、括号写法的变体也识别；编号两侧的空格忽略", () => {
    expect(whole("甲〔引：maoyuan-xingxiang-009〕乙")).toBe("甲「经云：金眼夜明灯」乙");
    expect(whole("甲【引:maoyuan-xingxiang-009】乙")).toBe("甲「经云：金眼夜明灯」乙");
    expect(whole("甲[引: maoyuan-xingxiang-009 ]乙")).toBe("甲「经云：金眼夜明灯」乙");
  });

  it("不认识的编号、重复引用、格式坏掉：整个占位符丢弃，不漏到输出", () => {
    const { out, r } = run(["甲〔引:no-such-id〕乙〔引:maoyuan-maose-061〕丙〔引:maoyuan-maose-061〕丁〔引:这条〕戊"]);
    expect(out).toBe("甲乙「纯白而尾独黑者，名雪里拖枪，最吉」丙丁戊");
    expect(r.dropped.map((d) => d.reason)).toEqual(["unknown_id", "duplicate", "malformed"]);
  });

  it("不是占位符的括号原样保留", () => {
    expect(whole("〔注〕与【说明】与[1]，以及〔引用〕")).toBe("〔注〕与【说明】与[1]，以及〔引用〕");
  });

  it("流结束时没写完的占位符丢弃；只剩一个「〔」则原样输出", () => {
    expect(whole("甲〔引:maoyuan-maos")).toBe("甲");
    expect(whole("甲〔引")).toBe("甲");
    expect(whole("甲〔引:")).toBe("甲");
    expect(whole("甲〔")).toBe("甲〔");
  });

  it("超长的坏占位符不会让替换器卡住，也不会漏出前缀", () => {
    const text = `甲〔引:${"a".repeat(300)}乙`;
    const out = whole(text);
    expect(out).not.toMatch(/〔引/);
    expect(out.startsWith("甲")).toBe(true);
    expect(out.length).toBeLessThan(text.length);
  });

  it("同一个 used 集合跨段共享：整篇同一条文只出现一次", () => {
    const used = new Set<string>();
    const a = run(["〔引:maoyuan-maose-061〕"], { used }).out;
    const b = run(["又〔引:maoyuan-maose-061〕"], { used }).out;
    expect(a).toContain("「");
    expect(b).toBe("又");
  });
});

describe("占位符被切在 chunk 之间", () => {
  const TEXT =
    "观其毛色，猫苑云：〔引:maoyuan-maose-061〕。又见额纹，古籍有云：〔引：maocheng-minghao-001〕。〔引:bad〕末句〔引:maoyuan-xingxiang-009〕〔";
  const expected = whole(TEXT);

  it("基准输出没有占位符残留", () => {
    expect(expected).not.toMatch(/[〔【[]引[:：]/);
    expect(expected).toContain("「纯白而尾独黑者，名雪里拖枪，最吉」");
    expect(expected.endsWith("〔")).toBe(true);
  });

  it("任意一个切点：输出与不切时完全一致", () => {
    for (let i = 0; i <= TEXT.length; i++) {
      expect(run(splitAt(TEXT, [i])).out, `切在 ${i}`).toBe(expected);
    }
  });

  it("任意两个切点（含空 chunk）", () => {
    for (let i = 0; i <= TEXT.length; i += 1) {
      for (let j = i; j <= TEXT.length; j += 3) {
        expect(run(splitAt(TEXT, [i, j])).out, `切在 ${i},${j}`).toBe(expected);
      }
    }
  });

  it("逐字喂入", () => {
    expect(run([...TEXT]).out).toBe(expected);
  });

  it("随机乱串 2000 组：切法不影响结果，输出里永远没有占位符残留", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    // 词元里不含单独的「引」与冒号：丢弃占位符后，前后文拼起来才不会凑出新的占位符。
    const alphabet = ["〔", "〕", "【", "】", "[", "]", "a", "-", "5", "x", "\n", "中", " ", "maoyuan-maose-061", "〔引:maoyuan-maose-061〕", "〔引:", "〔引：", "【引:maocheng-minghao-001】", "[引:bad]", "〔引:maoyuan-xingxiang-009 〕"];
    for (let n = 0; n < 2000; n++) {
      let text = "";
      const len = 1 + Math.floor(rnd() * 30);
      for (let k = 0; k < len; k++) text += alphabet[Math.floor(rnd() * alphabet.length)];
      const cuts = Array.from({ length: Math.floor(rnd() * 5) }, () => Math.floor(rnd() * (text.length + 1)));
      const a = whole(text);
      const b = run(splitAt(text, cuts)).out;
      expect(b, JSON.stringify(text)).toBe(a);
      expect(a, JSON.stringify(text)).not.toMatch(/[〔【[]引[:：]/);
    }
  });
});

describe("assembleSection：文本块与依据标签", () => {
  const raw = [
    "观其毛色，猫苑云：〔引:maoyuan-maose-061〕。",
    "",
    "另有说法，古籍有云：〔引:maocheng-minghao-001〕，又云：〔引:maoyuan-xingxiang-009〕。",
    "",
    "此外不下断语。〔引:bad-id〕",
    "",
    "   ",
  ].join("\n");

  it("有引文的块依据是古籍，没有的只能是推演；citeIds 按出现顺序", () => {
    const { blocks, citations, dropped } = assembleSection(raw, ALLOWED);
    expect(blocks.map((b) => b.basis)).toEqual(["classic", "classic", "derived"]);
    expect(blocks[0].citeIds).toEqual(["maoyuan-maose-061"]);
    expect(blocks[1].citeIds).toEqual(["maocheng-minghao-001", "maoyuan-xingxiang-009"]);
    expect(blocks[2].citeIds).toEqual([]);
    expect(blocks[2].text).toBe("此外不下断语。");
    expect(citations.map((c) => c.id)).toEqual(["maoyuan-maose-061", "maocheng-minghao-001", "maoyuan-xingxiang-009"]);
    expect(dropped.map((d) => d.reason)).toEqual(["unknown_id"]);
  });

  it("契约的引文不变式：每块「」片段依次等于 citeIds 的原文；推演块没有「」；无占位符残留", () => {
    const { blocks, citations } = assembleSection(raw, ALLOWED);
    const quoteOf = new Map(citations.map((c) => [c.id, c.quote]));
    for (const b of blocks) {
      const spans = [...b.text.matchAll(/「([^」]*)」/g)].map((m) => m[1]);
      if (b.basis === "derived") expect(spans).toEqual([]);
      else expect(spans).toEqual(b.citeIds.map((id) => quoteOf.get(id)));
      expect(b.text).not.toMatch(/〔引/);
    }
  });

  it("流式拼起来的文本与最终文本块一致（去掉段落空白后）", () => {
    const streamed = (() => {
      const r = new CitationReplacer({ allowed: ALLOWED });
      let out = "";
      for (const c of splitAt(raw, [5, 17, 40, 41, 90])) out += r.push(c);
      return out + r.flush();
    })();
    const finalText = assembleSection(raw, ALLOWED).blocks.map((b) => b.text).join("");
    expect(streamed.replace(/\s+/g, "")).toBe(finalText.replace(/\s+/g, ""));
  });

  it("空文本得到零个块", () => {
    expect(assembleSection("  \n\n ", ALLOWED).blocks).toEqual([]);
  });
});
