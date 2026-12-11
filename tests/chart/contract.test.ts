import { describe, expect, it } from "vitest";
import { ChartInputError, createChartEngine } from "../../lib/chart";
import {
  type Birth,
  checkPetInputAgainstClock,
  chartSchema,
  fixedClock,
  petInputSchema,
} from "../../lib/contracts";
import { compute, toPetInput } from "./helpers";
import { jieInstants, shanghaiParts } from "./oracle";

const CLOCK = fixedClock("2026-12-10T09:58:10Z");

/** 三种模式、十二个节的交节日、每个月的只知年月，凑成一批样例。 */
function sampleBirths(): Birth[] {
  const out: Birth[] = [
    { mode: "exact", year: 2021, month: 6, day: 15 },
    { mode: "exact", year: 2026, month: 12, day: 10 },
    { mode: "adoption", year: 2024, month: 2, day: 4 },
    { mode: "adoption", year: 2026, month: 3, day: 20 },
  ];
  for (let m = 1; m <= 12; m++) {
    out.push({ mode: "year_month", year: 2024, month: m, adoption: { year: 2025, month: 1, day: 8 } });
  }
  for (const y of [2023, 2024, 2025]) {
    for (const j of jieInstants(y)) {
      const p = shanghaiParts(j.at);
      out.push({ mode: "exact", year: p.year, month: p.month, day: p.day });
      out.push({ mode: "adoption", year: p.year, month: p.month, day: p.day });
    }
  }
  return out;
}

describe("输出符合契约 v1（严格 schema）", () => {
  const births = sampleBirths();

  it("样例输入本身通过 petInputSchema，且通过时钟规则", () => {
    for (const birth of births) {
      const input = toPetInput({ species: "testsp", birth });
      expect(petInputSchema.safeParse(input).success, JSON.stringify(birth)).toBe(true);
      expect(checkPetInputAgainstClock(input, CLOCK.now())).toEqual([]);
    }
  });

  it(`${births.length} 个样例的盘面逐个通过 chartSchema（含 strictObject：多一个字段就失败）`, () => {
    for (const birth of births) {
      const chart = compute({ species: "testsp", birth }, CLOCK);
      const parsed = chartSchema.safeParse(chart);
      expect(parsed.success, `${JSON.stringify(birth)}\n${parsed.success ? "" : parsed.error.message}`).toBe(true);
    }
  });

  it("流年流月在各个时刻都通过 chartSchema（asOf 只取日期）", () => {
    const base = compute({ species: "testsp", birth: { mode: "exact", year: 2020, month: 5, day: 20 } }, CLOCK);
    for (const iso of ["2026-01-01T00:00:00+08:00", "2026-02-04T04:01:00+08:00", "2026-12-31T23:59:59+08:00", "2030-07-01T12:00:00+08:00"]) {
      const chart = compute({ species: "testsp", birth: { mode: "exact", year: 2020, month: 5, day: 20 } }, fixedClock(iso));
      expect(chartSchema.safeParse(chart).success, iso).toBe(true);
      expect(chart.flow.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(chartSchema.safeParse(base).success).toBe(true);
  });

  it("species 原样透传：换一个合法物种标识，其余结果一字不差", () => {
    const birth: Birth = { mode: "exact", year: 2022, month: 8, day: 8 };
    const a = compute({ species: "testsp", birth }, CLOCK);
    const b = compute({ species: "other-sp", birth }, CLOCK);
    expect(b.species).toBe("other-sp");
    expect({ ...b, species: a.species }).toEqual(a);
  });
});

describe("createChartEngine：契约里的 ChartEngine", () => {
  const engine = createChartEngine();
  const input = toPetInput({ species: "testsp", birth: { mode: "year_month", year: 2023, month: 3, adoption: { year: 2023, month: 5, day: 20 } } });

  it("computeChart 返回完整盘面（含 flow），与直接调用一致", async () => {
    const chart = await engine.computeChart(input, CLOCK);
    expect(chart).toEqual(compute({ species: "testsp", birth: input.birth }, CLOCK));
    expect(chart.flow.year.ganzhi).toBe("丙午");
  });

  it("computeFlow 只重算流年流月：换时钟后命盘不变、flow 变化", async () => {
    const chart = await engine.computeChart(input, CLOCK);
    const flow = await engine.computeFlow(chart, fixedClock("2027-06-01T04:00:00Z"));
    expect(flow.year.ganzhi).toBe("丁未");
    expect(flow.asOf).toBe("2027-06-01");
    expect(chartSchema.safeParse({ ...chart, flow }).success).toBe(true);
  });

  it("可以被创建多次，互不影响", async () => {
    const a = await createChartEngine().computeChart(input, CLOCK);
    const b = await createChartEngine().computeChart(input, CLOCK);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe("引擎的校验与契约的时钟规则一致", () => {
  const cases: { name: string; birth: Birth }[] = [
    { name: "明天出生", birth: { mode: "exact", year: 2026, month: 12, day: 11 } },
    { name: "今天出生", birth: { mode: "exact", year: 2026, month: 12, day: 10 } },
    { name: "到家日在明天", birth: { mode: "adoption", year: 2026, month: 12, day: 11 } },
    { name: "只知年月：下个月", birth: { mode: "year_month", year: 2027, month: 1, adoption: { year: 2026, month: 12, day: 1 } } },
    { name: "只知年月：到家日早于出生月", birth: { mode: "year_month", year: 2025, month: 6, adoption: { year: 2025, month: 5, day: 31 } } },
    { name: "只知年月：到家日在明天", birth: { mode: "year_month", year: 2025, month: 6, adoption: { year: 2026, month: 12, day: 11 } } },
    { name: "只知年月：到家日恰是出生月 1 日", birth: { mode: "year_month", year: 2025, month: 6, adoption: { year: 2025, month: 6, day: 1 } } },
  ];

  for (const c of cases) {
    it(c.name, () => {
      const input = toPetInput({ species: "testsp", birth: c.birth });
      const issues = checkPetInputAgainstClock(input, CLOCK.now());
      if (issues.length === 0) {
        expect(() => compute({ species: "testsp", birth: c.birth }, CLOCK)).not.toThrow();
      } else {
        let error: unknown;
        try {
          compute({ species: "testsp", birth: c.birth }, CLOCK);
        } catch (e) {
          error = e;
        }
        expect(error).toBeInstanceOf(ChartInputError);
        expect((error as ChartInputError).code).toBe(issues[0]!.code);
        expect((error as ChartInputError).message).toBe(issues[0]!.message);
      }
    });
  }
});
