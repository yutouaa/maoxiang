import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { computeChart } from "@/lib/chart/chart";
import { BRANCHES, ELEMENTS, STEMS } from "@/lib/contracts";
import { ELEMENT_CYCLE } from "@/lib/hepan/elements";
import { loadHepan } from "@/lib/hepan/load";
import { pairPets } from "@/lib/hepan/pair";
import { BRANCH_CYCLE, rankSeats, STEM_CYCLE, type SeatEntry } from "@/lib/hepan/seats";
import type { HepanPet } from "@/lib/hepan/types";
import { findRedlines, parseRedline } from "@/lib/reading/redline";

const data = loadHepan("cat")!;
const clock = { now: () => new Date("2026-12-22T12:00:00+08:00") };

/** 用真实排盘引擎起一张盘。 */
function pet(id: string, date: string, extra: Partial<HepanPet> = {}): HepanPet {
  const [year, month, day] = date.split("-").map(Number);
  const chart = computeChart({ species: "cat", name: id, sex: "female", birth: { mode: "exact", year, month, day } } as never, clock);
  return { id, name: id, chart, ...extra };
}

test("浏览器端抄的干支、五行顺序和契约一致", () => {
  expect([ELEMENT_CYCLE, STEM_CYCLE, BRANCH_CYCLE]).toEqual([[...ELEMENTS], [...STEMS], [...BRANCHES]]);
});

describe("合盘", () => {
  test("关系取年支，年支无关系再看日支；两边对调结论不变", () => {
    const pets = ["2020-03-01", "2021-03-01", "2022-05-17", "2023-08-09", "2024-11-30", "2025-01-02", "2019-07-07"].map((d) => pet(d, d));
    for (const a of pets) {
      for (const b of pets) {
        if (a === b) continue;
        const x = pairPets(data, a, b);
        const y = pairPets(data, b, a);
        expect([y.relation, y.pillar, y.title]).toEqual([x.relation, x.pillar, x.title]);
        expect(y.yielding.first).toBe(x.yielding.first);
        expect(x.comment).not.toMatch(/\{\w+\}/);
        if (x.relation === "none") expect(x.pair).toBe("");
        else expect(x.comment).toContain(x.pair);
      }
    }
  });

  test("子年与丑年相合，子年与午年相冲", () => {
    const rat = pet("甲", "2020-06-15");
    const ox = pet("乙", "2021-06-15");
    const horse = pet("丙", "2026-06-15");
    expect(pairPets(data, rat, ox)).toMatchObject({ relation: "合", pillar: "year", pair: "子丑", title: "抱团取暖" });
    expect(pairPets(data, rat, horse)).toMatchObject({ relation: "冲", pillar: "year", pair: "子午", title: "冤家路窄" });
  });

  test("谁让着谁：被克的让着克它的，生的让着被生的，同五行不分高下", () => {
    const base = pet("甲", "2020-06-15");
    const as = (id: string, element: "木" | "火" | "土"): HepanPet => ({ id, name: id, chart: { ...base.chart, dayMaster: { ...base.chart.dayMaster, element } } });
    expect(pairPets(data, as("木猫", "木"), as("土猫", "土")).yielding.text).toBe("土猫让着木猫");
    expect(pairPets(data, as("土猫", "土"), as("木猫", "木")).yielding.text).toBe("土猫让着木猫");
    expect(pairPets(data, as("木猫", "木"), as("火猫", "火")).yielding.text).toBe("木猫让着火猫");
    expect(pairPets(data, as("甲", "火"), as("乙", "火")).yielding).toMatchObject({ text: "半斤八两", first: null });
  });

  test("相处点评要两只都做过测试", () => {
    const a = pet("甲", "2020-06-15", { socialSide: 0 });
    const b = pet("乙", "2021-06-15", { socialSide: 1 });
    expect(pairPets(data, a, b).social).toBe("你热你的，我静我的");
    expect(pairPets(data, a, { ...b, socialSide: null }).social).toBeNull();
  });
});

describe("座次", () => {
  const entry = (id: string, date: string, answers: (0 | 1)[]): SeatEntry => ({ ...pet(id, date), answers });
  const four = [
    entry("团子", "2020-06-15", [0, 0, 0]),
    entry("年糕", "2021-06-15", [0, 0, 1]),
    entry("花卷", "2022-06-15", [0, 1, 1]),
    entry("煤球", "2023-06-15", [1, 1, 1]),
  ];

  test("分高的在前，头一只当家，末一只老好猫", () => {
    expect(rankSeats(data, four).map((s) => [s.name, s.title])).toEqual([
      ["团子", "当家的"],
      ["年糕", "二把手"],
      ["花卷", "三当家"],
      ["煤球", "老好猫"],
    ]);
  });

  test("同分时结果与传入顺序无关", () => {
    const tied = ["2020-06-15", "2021-03-03", "2022-09-09", "2023-12-01", "2024-02-20"].map((d, i) => entry(`猫${i}`, d, [0, 1, 0]));
    const order = rankSeats(data, tied).map((s) => s.id);
    expect(rankSeats(data, [...tied].reverse()).map((s) => s.id)).toEqual(order);
    expect(rankSeats(data, [tied[2], tied[0], tied[4], tied[1], tied[3]]).map((s) => s.id)).toEqual(order);
  });

  test("只数和答案数不对就拒绝", () => {
    expect(() => rankSeats(data, four.slice(0, 1))).toThrow();
    expect(() => rankSeats(data, [four[0], { ...four[1], answers: [0] }])).toThrow();
  });
});

describe("合盘数据", () => {
  test.each(["cat", "fixture-dog"])("%s 的 hepan.json 能读出来，没有红线词", (species) => {
    const loaded = loadHepan(species)!;
    expect(loaded.species).toBe(species);
    const redline = parseRedline(JSON.parse(readFileSync("species/cat/prompts/redline.json", "utf8")));
    const strings: string[] = [];
    const walk = (v: unknown) => (typeof v === "string" ? strings.push(v) : v && typeof v === "object" ? Object.values(v).forEach(walk) : 0);
    walk(loaded);
    expect(strings.flatMap((s) => findRedlines(s, redline).map((h) => `${h.term}：${s}`))).toEqual([]);
  });

  test("没有这项数据的物种返回 null", () => {
    expect(loadHepan("no-such-species")).toBeNull();
  });
});
