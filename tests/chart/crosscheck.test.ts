import { describe, expect, it } from "vitest";
import { fixedClock } from "../../lib/contracts";
import {
  CROSSCHECK_NOW,
  type Ymd,
  compareJieTimes,
  crosscheckFlow,
  crosscheckLunar,
  randomDates,
} from "./crosscheck-lib";
import { compute } from "./helpers";
import { jieInstants, shanghaiParts } from "./oracle";

const RANDOM_1000 = randomDates(1000, 20261210, { year: 1990, month: 1, day: 1 }, { year: 2026, month: 12, day: 10 });

describe("T3-4 对拍 lunar-javascript：1000 个随机日期（1990 到 2026）", () => {
  const result = crosscheckLunar(RANDOM_1000);

  it("样本是 1000 个互不相同的日期", () => {
    expect(RANDOM_1000).toHaveLength(1000);
    expect(new Set(RANDOM_1000.map((d) => `${d.year}-${d.month}-${d.day}`)).size).toBe(1000);
    expect(result.total).toBe(1000);
  });

  it("与「当天 12:00 精确取法」的差异为 0", () => {
    expect(result.exactDiffs).toEqual([]);
  });

  it("十神、纳音的差异为 0", () => {
    expect(result.factDiffs).toEqual([]);
  });

  it("与「按日取法」的每一条差异都能由交节日解释", () => {
    expect(result.byDayDiffs.filter((d) => d.explanation === null)).toEqual([]);
  });

  it("日柱在任何取法下都没有差异", () => {
    expect(result.byDayDiffs.filter((d) => d.field === "日柱")).toEqual([]);
  });
});

describe("T3-4 对拍 lunar-javascript：1990 到 2026 年全部交节日（444 个节）", () => {
  const jieDates: Ymd[] = [];
  for (let y = 1990; y <= 2026; y++) {
    for (const j of jieInstants(y)) {
      const p = shanghaiParts(j.at);
      jieDates.push({ year: p.year, month: p.month, day: p.day });
    }
  }
  const result = crosscheckLunar(jieDates);

  it("共 444 个交节日，全部被标记", () => {
    expect(jieDates).toHaveLength(444);
    expect(result.jieDays).toBe(444);
  });

  it("精确取法与十神纳音：差异为 0", () => {
    expect(result.exactDiffs).toEqual([]);
    expect(result.factDiffs).toEqual([]);
  });

  it("按日取法的差异全部可解释；且恰好出现在「正午之后交节」的交节日", () => {
    expect(result.byDayDiffs.filter((d) => d.explanation === null)).toEqual([]);
    // 反向：每个正午之后交节的交节日，月柱都应有一条差异
    const expectedMonthDiffs = jieDates.filter((d) => {
      const c = compute({ species: "testsp", birth: { mode: "exact", ...d } }, fixedClock(CROSSCHECK_NOW));
      return Number(c.boundary.termTime!.slice(11, 13)) >= 12;
    }).length;
    expect(result.byDayDiffs.filter((d) => d.field === "月柱")).toHaveLength(expectedMonthDiffs);
    expect(expectedMonthDiffs).toBeGreaterThan(100); // 约一半的交节日在正午之后
  });
});

describe("T3-4 对拍流年流月：1000 个随机时刻（1990 到 2026）", () => {
  it("与 lunar-javascript 精确取法的差异为 0", () => {
    const r = crosscheckFlow(1000, 20261211, 1990, 2026);
    expect(r.total).toBe(1000);
    expect(r.diffs).toEqual([]);
  });
});

describe("T3-4 对拍交节时刻：tyme4ts 对 astronomy-engine（独立的太阳视黄经求解）", () => {
  const dev = compareJieTimes(1990, 2026);

  it("1990 到 2026 年共 444 个节，差异都在一分钟以内", () => {
    expect(dev.total).toBe(444);
    expect(dev.over60).toEqual([]);
    expect(dev.maxSeconds).toBeLessThan(60);
  });
});
