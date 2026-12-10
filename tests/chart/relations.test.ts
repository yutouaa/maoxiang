import { EarthBranch } from "tyme4ts";
import { describe, expect, it } from "vitest";
import { branchRelations, relationsAgainstNatal } from "../../lib/chart/relations";
import { BRANCHES } from "./oracle";

const rel = (a: string, b: string) => branchRelations(a, b);

describe("T3-3 冲合刑害破标记", () => {
  it("六冲：6 对，与 tyme4ts 的对冲一致", () => {
    let pairs = 0;
    for (const a of BRANCHES) {
      const opposite = EarthBranch.fromName(a).getOpposite().getName();
      expect(rel(a, opposite)).toContain("冲");
      for (const b of BRANCHES) {
        if (rel(a, b).includes("冲")) {
          expect(b).toBe(opposite);
          pairs++;
        }
      }
    }
    expect(pairs).toBe(12); // 有序对
  });

  it("六合：6 对，与 tyme4ts 的六合一致", () => {
    for (const a of BRANCHES) {
      const combine = EarthBranch.fromName(a).getCombine().getName();
      for (const b of BRANCHES) {
        expect(rel(a, b).includes("合"), `${a}${b}`).toBe(b === combine);
      }
    }
  });

  it("六害：6 对，与 tyme4ts 的六害一致", () => {
    for (const a of BRANCHES) {
      const harm = EarthBranch.fromName(a).getHarm().getName();
      for (const b of BRANCHES) {
        expect(rel(a, b).includes("害"), `${a}${b}`).toBe(b === harm);
      }
    }
  });

  it("刑：寅巳申、丑未戌、子卯各组两两成刑，辰午酉亥自刑，其余无", () => {
    for (const [a, b] of [["寅", "巳"], ["巳", "申"], ["申", "寅"], ["丑", "未"], ["未", "戌"], ["戌", "丑"], ["子", "卯"]]) {
      expect(rel(a!, b!), `${a}${b}`).toContain("刑");
      expect(rel(b!, a!), `${b}${a}`).toContain("刑");
    }
    for (const s of ["辰", "午", "酉", "亥"]) expect(rel(s, s)).toContain("刑");
    for (const s of ["子", "丑", "寅", "卯", "巳", "未", "申", "戌"]) expect(rel(s, s)).not.toContain("刑");
    // 不在同一组的不成刑
    expect(rel("寅", "丑")).not.toContain("刑");
    expect(rel("子", "午")).not.toContain("刑");
  });

  it("六破：子酉、丑辰、寅亥、卯午、巳申、未戌", () => {
    for (const [a, b] of [["子", "酉"], ["丑", "辰"], ["寅", "亥"], ["卯", "午"], ["巳", "申"], ["未", "戌"]]) {
      expect(rel(a!, b!)).toContain("破");
      expect(rel(b!, a!)).toContain("破");
    }
    expect(rel("子", "午")).not.toContain("破");
  });

  it("关系对称：rel(a,b) 与 rel(b,a) 完全相同；十二支两两共 144 格", () => {
    let n = 0;
    for (const a of BRANCHES) {
      for (const b of BRANCHES) {
        expect(rel(a, b)).toEqual(rel(b, a));
        n++;
      }
    }
    expect(n).toBe(144);
  });

  it("同一对地支有多种关系时全部给出，顺序固定为 冲、合、刑、害、破", () => {
    expect(rel("寅", "申")).toEqual(["冲", "刑"]); // 寅申冲，又在寅巳申三刑里
    expect(rel("寅", "亥")).toEqual(["合", "破"]);
    expect(rel("巳", "申")).toEqual(["合", "刑", "破"]);
    expect(rel("寅", "巳")).toEqual(["刑", "害"]);
    expect(rel("丑", "未")).toEqual(["冲", "刑"]);
    expect(rel("未", "戌")).toEqual(["刑", "破"]);
  });

  it("对三柱的标记：按 年、月、日 的顺序，同柱内按类型顺序", () => {
    expect(
      relationsAgainstNatal("申", { year: "寅", month: "亥", day: "巳" }),
    ).toEqual([
      { type: "冲", with: "year" },
      { type: "刑", with: "year" },
      { type: "害", with: "month" },
      { type: "合", with: "day" },
      { type: "刑", with: "day" },
      { type: "破", with: "day" },
    ]);
  });

  it("没有任何关系时返回空数组", () => {
    expect(relationsAgainstNatal("子", { year: "寅", month: "辰", day: "申" })).toEqual([]);
  });
});
