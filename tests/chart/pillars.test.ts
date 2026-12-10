import { describe, expect, it } from "vitest";
import { computeChart, fixedClock } from "../../lib/chart";
import type { Birth, ChartJSON } from "../../lib/chart";
import { JIE, jieInstants, noonPillars, shanghaiParts } from "./oracle";

const CLOCK = fixedClock("2026-12-10T09:58:10Z");
const chartOf = (birth: Birth): ChartJSON => computeChart({ species: "t", birth }, CLOCK);
const exact = (year: number, month: number, day: number): Birth => ({ mode: "exact", year, month, day });
const three = (c: ChartJSON) => ({ year: c.pillars.year.ganzhi, month: c.pillars.month.ganzhi, day: c.pillars.day.ganzhi });

describe("T3-1 立春前后（任务书点名的三天）", () => {
  it("2024-02-03 立春前：癸卯 乙丑 丁酉", () => {
    const c = chartOf(exact(2024, 2, 3));
    expect(three(c)).toEqual({ year: "癸卯", month: "乙丑", day: "丁酉" });
    expect(c.boundary).toEqual({ jieDay: false, assumption: "noon" });
  });

  it("2024-02-04 立春当天（16:27 交节）：正午在交节前，仍算癸卯 乙丑，并标记交节日", () => {
    const c = chartOf(exact(2024, 2, 4));
    expect(three(c)).toEqual({ year: "癸卯", month: "乙丑", day: "戊戌" });
    expect(c.boundary.jieDay).toBe(true);
    expect(c.boundary.term).toBe("立春");
    expect(c.boundary.termTime).toMatch(/^2024-02-04T16:27:0\d\+08:00$/);
    expect(c.pillars.year.confidence).toBe("medium");
    expect(c.pillars.month.confidence).toBe("medium");
    expect(c.pillars.day.confidence).toBe("high");
    expect(c.pillars.year.note).toContain("交节前年柱癸卯，交节后甲辰");
    expect(c.pillars.month.note).toContain("交节前月柱乙丑，交节后丙寅");
    expect(c.warnings).toEqual(["出生日是交节日（立春 16:27）：无出生时刻，按正午起算，年柱和月柱可能与实际不同。"]);
  });

  it("2024-02-05 立春后：甲辰 丙寅 己亥", () => {
    const c = chartOf(exact(2024, 2, 5));
    expect(three(c)).toEqual({ year: "甲辰", month: "丙寅", day: "己亥" });
    expect(c.boundary.jieDay).toBe(false);
  });
});

/** 36 个节：2024、2025、2026 年各 12 个。 */
const JIE_CASES = [2024, 2025, 2026].flatMap((year) =>
  jieInstants(year).map((j) => ({ year, ...j, local: shanghaiParts(j.at) })),
);

describe("T3-1 十二个节在 2024 到 2026 年的前一天、当天、后一天（与独立手算口径逐项对照）", () => {
  it("共 36 个节", () => {
    expect(JIE_CASES).toHaveLength(36);
  });

  for (const j of JIE_CASES) {
    const { year, month, day } = j.local;
    const label = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")} ${j.name}`;
    const before = shanghaiParts(new Date(j.at.getTime() - 86400000));
    const after = shanghaiParts(new Date(j.at.getTime() + 86400000));

    it(`${label}：前一天、当天、后一天的三柱`, () => {
      for (const p of [before, j.local, after]) {
        const c = chartOf(exact(p.year, p.month, p.day));
        expect(three(c), `${p.year}-${p.month}-${p.day}`).toEqual(noonPillars(p.year, p.month, p.day));
      }
    });

    it(`${label}：只有当天标记交节日，节名与时刻正确`, () => {
      const dayBefore = chartOf(exact(before.year, before.month, before.day));
      const dayOf = chartOf(exact(year, month, day));
      const dayAfter = chartOf(exact(after.year, after.month, after.day));
      expect(dayBefore.boundary.jieDay).toBe(false);
      expect(dayAfter.boundary.jieDay).toBe(false);
      expect(dayOf.boundary.jieDay).toBe(true);
      expect(dayOf.boundary.term).toBe(j.name);
      // termTime 与独立天文算法相差在两分钟内
      const reported = new Date(dayOf.boundary.termTime!).getTime();
      expect(Math.abs(reported - j.at.getTime())).toBeLessThan(120_000);
    });

    it(`${label}：交节日按正午归属——交节在正午前算新月，在正午后算旧月`, () => {
      const dayOf = chartOf(exact(year, month, day));
      const prevDay = chartOf(exact(before.year, before.month, before.day));
      const afterNoon = j.local.hour >= 12;
      if (afterNoon) {
        expect(dayOf.pillars.month.ganzhi).toBe(prevDay.pillars.month.ganzhi);
      } else {
        expect(dayOf.pillars.month.ganzhi).not.toBe(prevDay.pillars.month.ganzhi);
      }
    });
  }

  it("只有「节」会标记交节日，中气（冬至、大寒等）不标记", () => {
    // 2024-12-21 冬至、2024-01-20 大寒
    expect(chartOf(exact(2024, 12, 21)).boundary.jieDay).toBe(false);
    expect(chartOf(exact(2024, 1, 20)).boundary.jieDay).toBe(false);
  });

  it("非立春的交节日：只下调月柱的可信度，年柱不受影响", () => {
    const c = chartOf(exact(2025, 3, 5)); // 惊蛰 2025-03-05
    expect(c.boundary.term).toBe("惊蛰");
    expect(c.pillars.year.confidence).toBe("high");
    expect(c.pillars.year.note).toBeUndefined();
    expect(c.pillars.month.confidence).toBe("medium");
    expect(c.warnings[0]).toContain("月柱可能与实际不同");
    expect(c.warnings[0]).not.toContain("年柱");
  });

  it("交节时刻最接近正午的两个例子：2025-11-07 立冬 12:04、2024-06-05 芒种 12:09，正午仍在交节前", () => {
    for (const [y, m, d, term] of [
      [2025, 11, 7, "立冬"],
      [2024, 6, 5, "芒种"],
    ] as const) {
      const c = chartOf(exact(y, m, d));
      expect(c.boundary.term).toBe(term);
      const prev = chartOf(exact(...ymdBefore(y, m, d)));
      expect(c.pillars.month.ganzhi).toBe(prev.pillars.month.ganzhi);
    }
  });
});

function ymdBefore(y: number, m: number, d: number): [number, number, number] {
  const p = shanghaiParts(new Date(Date.UTC(y, m - 1, d, 4) - 86400000));
  return [p.year, p.month, p.day];
}

describe("T3-1 全年逐日与独立手算口径一致（2024 到 2026，共 1096 天）", () => {
  it("年柱、月柱、日柱逐日一致", () => {
    let n = 0;
    for (let t = Date.UTC(2024, 0, 1); t <= Date.UTC(2026, 11, 31); t += 86400000) {
      const dt = new Date(t);
      const y = dt.getUTCFullYear();
      const m = dt.getUTCMonth() + 1;
      const d = dt.getUTCDate();
      // 2026-12-10 之后是「未来」，这里只比较已过去的日期
      if (Date.UTC(y, m - 1, d) > Date.UTC(2026, 11, 10)) continue;
      expect(three(chartOf(exact(y, m, d))), `${y}-${m}-${d}`).toEqual(noonPillars(y, m, d));
      n++;
    }
    expect(n).toBeGreaterThan(1000);
  });
});

describe("T3-1 只知年月（year_month）", () => {
  const ym = (year: number, month: number, adoption = { year: 2026, month: 6, day: 1 }): Birth => ({
    mode: "year_month",
    year,
    month,
    adoption,
  });

  it("年柱、月柱取当月 15 日，日柱用到家日代用，来源与可信度如表", () => {
    const c = chartOf(ym(2024, 5, { year: 2024, month: 7, day: 1 }));
    const expected = noonPillars(2024, 5, 15);
    expect(c.mode).toBe("year_month");
    expect(c.pillars.year.ganzhi).toBe(expected.year);
    expect(c.pillars.month.ganzhi).toBe(expected.month);
    expect(c.pillars.day.ganzhi).toBe(noonPillars(2024, 7, 1).day);
    expect(c.pillars.year).toMatchObject({ source: "birth", confidence: "high" });
    expect(c.pillars.month).toMatchObject({ source: "birth", confidence: "medium" });
    expect(c.pillars.day).toMatchObject({ source: "substitute", confidence: "low" });
    expect(c.pillars.day.note).toBe("只知年月，日柱用到家日代用，仅供参考。");
  });

  it("当月交节要提示：给出节名、交节日与交节前后的月柱", () => {
    const c = chartOf(ym(2024, 5)); // 立夏 2024-05-05 08:10
    expect(c.boundary.jieDay).toBe(false);
    expect(c.boundary.term).toBe("立夏");
    expect(c.boundary.termTime).toMatch(/^2024-05-05T08:10:/);
    expect(c.warnings).toEqual([
      "只知出生年月：日柱用到家日代用，月柱按当月15日起算。",
      "当月立夏交节在5日，出生在此之前的话，月柱会不同。",
    ]);
    expect(c.pillars.month.note).toBe("只知年月，按当月15日起算；当月立夏在5日 08:10交节，交节前月柱戊辰，交节后己巳。");
  });

  it("2 月出生：立春落在当月，年柱也要提示", () => {
    const c = chartOf(ym(2024, 2));
    expect(c.pillars.year).toMatchObject({ source: "birth", confidence: "medium" });
    expect(c.pillars.year.note).toBe("当月立春在4日 16:27交节，交节前年柱癸卯，交节后甲辰。");
    expect(c.warnings[1]).toBe("当月立春交节在4日，出生在此之前的话，年柱与月柱都会不同。");
    // 取 2 月 15 日：已过立春，年柱为甲辰
    expect(c.pillars.year.ganzhi).toBe("甲辰");
  });

  it("1 月出生：立春未到，年柱仍可信（只是月柱有交节提示）", () => {
    const c = chartOf(ym(2024, 1));
    expect(c.pillars.year.confidence).toBe("high");
    expect(c.pillars.year.ganzhi).toBe("癸卯");
    expect(c.boundary.term).toBe("小寒");
  });

  it("每个月都恰有一个节，可信度与代用标记不随月份变化", () => {
    const terms = new Set<string>();
    for (let m = 1; m <= 12; m++) {
      const c = chartOf(ym(2025, m, { year: 2025, month: 12, day: 1 }));
      terms.add(c.boundary.term!);
      expect(c.pillars.day.source).toBe("substitute");
      expect(c.pillars.month.confidence).toBe("medium");
      expect(c.pillars.year.confidence).toBe(m === 2 ? "medium" : "high");
    }
    expect(terms.size).toBe(12);
    expect([...terms]).toEqual(JIE.map((j) => j.name));
  });

  it("出生在本月时，参照日不能晚于今天：2026-12-05 时间点上「2026 年 12 月」的月柱在大雪之前", () => {
    const early = computeChart(
      { species: "t", birth: ym(2026, 12, { year: 2026, month: 12, day: 3 }) },
      fixedClock("2026-12-05T04:00:00Z"), // 北京时间 12-05 12:00，大雪在 12-07
    );
    // 参照日取 5 日而不是 15 日，月柱为大雪之前的己亥
    expect(early.pillars.month.ganzhi).toBe("己亥");
    expect(early.warnings[0]).toContain("月柱按当月5日起算");

    const late = chartOf(ym(2026, 12, { year: 2026, month: 12, day: 8 })); // 今天 12-10
    expect(late.pillars.month.ganzhi).toBe("庚子");
    expect(late.warnings[0]).toContain("月柱按当月10日起算");
  });
});

describe("T3-1 到家日（adoption）", () => {
  it("三柱都按到家日，来源为 adoption，整体降一档可信度", () => {
    const c = chartOf({ mode: "adoption", year: 2025, month: 8, day: 20 });
    const expected = noonPillars(2025, 8, 20);
    expect(three(c)).toEqual(expected);
    for (const k of ["year", "month", "day"] as const) {
      expect(c.pillars[k]).toMatchObject({ source: "adoption", confidence: "medium" });
    }
    expect(c.warnings).toEqual(["未知出生日期：三柱均按到家日起盘（到家日盘），不是出生盘。"]);
    expect(c.boundary).toEqual({ jieDay: false, assumption: "noon" });
  });

  it("到家日恰是交节日：月柱降为 low，并写进提醒", () => {
    const c = chartOf({ mode: "adoption", year: 2025, month: 3, day: 5 }); // 惊蛰
    expect(c.boundary).toMatchObject({ jieDay: true, term: "惊蛰" });
    expect(c.pillars.month.confidence).toBe("low");
    expect(c.pillars.year.confidence).toBe("medium");
    expect(c.warnings).toHaveLength(2);
    expect(c.warnings[1]).toBe("到家日是交节日（惊蛰 16:07）：无出生时刻，按正午起算，月柱可能与实际不同。");
  });
});

describe("T3-1 三种模式的 source、confidence、说明文字（表驱动）", () => {
  const table: {
    name: string;
    birth: Birth;
    source: [string, string, string];
    confidence: [string, string, string];
    hasNote: [boolean, boolean, boolean];
  }[] = [
    {
      name: "精确日期，非交节日",
      birth: exact(2025, 7, 20),
      source: ["birth", "birth", "birth"],
      confidence: ["high", "high", "high"],
      hasNote: [false, false, false],
    },
    {
      name: "精确日期，交节日（惊蛰）",
      birth: exact(2025, 3, 5),
      source: ["birth", "birth", "birth"],
      confidence: ["high", "medium", "high"],
      hasNote: [false, true, false],
    },
    {
      name: "精确日期，立春日",
      birth: exact(2025, 2, 3),
      source: ["birth", "birth", "birth"],
      confidence: ["medium", "medium", "high"],
      hasNote: [true, true, false],
    },
    {
      name: "只知年月，非 2 月",
      birth: { mode: "year_month", year: 2025, month: 7, adoption: { year: 2025, month: 9, day: 1 } },
      source: ["birth", "birth", "substitute"],
      confidence: ["high", "medium", "low"],
      hasNote: [false, true, true],
    },
    {
      name: "只知年月，2 月",
      birth: { mode: "year_month", year: 2025, month: 2, adoption: { year: 2025, month: 9, day: 1 } },
      source: ["birth", "birth", "substitute"],
      confidence: ["medium", "medium", "low"],
      hasNote: [true, true, true],
    },
    {
      name: "到家日，非交节日",
      birth: { mode: "adoption", year: 2025, month: 7, day: 20 },
      source: ["adoption", "adoption", "adoption"],
      confidence: ["medium", "medium", "medium"],
      hasNote: [false, false, false],
    },
    {
      name: "到家日，立春日",
      birth: { mode: "adoption", year: 2025, month: 2, day: 3 },
      source: ["adoption", "adoption", "adoption"],
      confidence: ["low", "low", "medium"],
      hasNote: [true, true, false],
    },
  ];

  for (const row of table) {
    it(row.name, () => {
      const c = chartOf(row.birth);
      const ps = [c.pillars.year, c.pillars.month, c.pillars.day];
      expect(ps.map((p) => p.source)).toEqual(row.source);
      expect(ps.map((p) => p.confidence)).toEqual(row.confidence);
      expect(ps.map((p) => p.note !== undefined)).toEqual(row.hasNote);
    });
  }
});

describe("T3-1 边界年份", () => {
  it("1900 年与今天都能排盘", () => {
    const c = chartOf(exact(1900, 1, 1));
    expect(three(c)).toEqual(noonPillars(1900, 1, 1));
    expect(chartOf(exact(2026, 12, 10)).mode).toBe("exact");
  });

  it("子时口径：只按公历日期取日柱，23:30 之类的时刻不参与", () => {
    // 2024-02-03 的日柱是丁酉；不会因为「也许是夜里生的」而变成次日
    expect(chartOf(exact(2024, 2, 3)).pillars.day.ganzhi).toBe("丁酉");
  });
});
