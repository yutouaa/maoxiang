import { describe, expect, it } from "vitest";
import { computeChart, computeFlow, fixedClock } from "../../lib/chart";
import type { Birth, ChartJSON } from "../../lib/chart";
import { JIE, jieInstants, shanghaiParts, yearMonthPillarsAt } from "./oracle";

const exact = (year: number, month: number, day: number): Birth => ({ mode: "exact", year, month, day });
const chartAt = (birth: Birth, now: string): ChartJSON => computeChart({ species: "t", birth }, fixedClock(now));

// 2024-02-03 的命盘：癸卯 乙丑 丁酉，日主丁
const BASE = chartAt(exact(2024, 2, 3), "2026-12-10T09:58:10Z");
const flowAt = (iso: string) => computeFlow(BASE, fixedClock(iso));
const fmt = (p: ReturnType<typeof shanghaiParts>) =>
  `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;

describe("T3-3 流年流月：已知用例", () => {
  it("2026-12-10：丙午年、庚子月，起止日、十神与冲合刑害标记", () => {
    const f = BASE.flow;
    expect(f.asOf).toBe("2026-12-10T17:58:10+08:00");
    expect(f.year).toEqual({
      ganzhi: "丙午",
      tenGod: "劫财", // 丙火对日主丁火：同五行异性
      relations: [
        { type: "破", with: "year" }, // 午卯破
        { type: "害", with: "month" }, // 午丑害
      ],
      from: "2026-02-04",
      to: "2027-02-04",
    });
    expect(f.month).toEqual({
      ganzhi: "庚子",
      tenGod: "正财", // 丁火克庚金，异性
      relations: [
        { type: "刑", with: "year" }, // 子卯无礼之刑
        { type: "合", with: "month" }, // 子丑合
        { type: "破", with: "day" }, // 子酉破
      ],
      from: "2026-12-07",
      to: "2027-01-05",
    });
  });

  it("computeFlow 单独调用与 computeChart 内嵌的 flow 完全一致", () => {
    const again = computeFlow(BASE, fixedClock("2026-12-10T09:58:10Z"));
    expect(again).toEqual(BASE.flow);
  });

  it("同一张命盘换一个时钟，流年流月跟着变，命盘不变", () => {
    const before = JSON.stringify(BASE.pillars);
    const f = flowAt("2027-03-10T04:00:00Z");
    expect(f.year.ganzhi).toBe("丁未");
    expect(f.month.ganzhi).toBe("癸卯"); // 惊蛰 2027-03-06 起
    expect(JSON.stringify(BASE.pillars)).toBe(before);
  });
});

describe("T3-3 年初、年末与跨年", () => {
  it("2026-01-01：立春未到，仍是乙巳年；小寒未到，仍是戊子月", () => {
    const f = flowAt("2025-12-31T16:00:00Z"); // 北京时间 2026-01-01 00:00:00
    expect(f.asOf).toBe("2026-01-01T00:00:00+08:00");
    expect(f.year).toMatchObject({ ganzhi: "乙巳", from: "2025-02-03", to: "2026-02-04" });
    expect(f.month).toMatchObject({ ganzhi: "戊子", from: "2025-12-07", to: "2026-01-05" });
  });

  it("2026-12-31 23:59:59（北京时间）：丙午年、庚子月；下一刻 2027-01-01 仍是同年同月", () => {
    const end = flowAt("2026-12-31T15:59:59Z");
    expect(end.asOf).toBe("2026-12-31T23:59:59+08:00");
    expect(end.year.ganzhi).toBe("丙午");
    expect(end.month.ganzhi).toBe("庚子");
    const next = flowAt("2026-12-31T16:00:00Z");
    expect(next.year.ganzhi).toBe("丙午");
    expect(next.month).toMatchObject({ ganzhi: "庚子", from: "2026-12-07", to: "2027-01-05" });
  });

  it("服务器时钟是 UTC 的 2026-12-31 20:00，北京时间已是 2027-01-01，asOf 取北京时间", () => {
    const f = flowAt("2026-12-31T20:00:00Z");
    expect(f.asOf).toBe("2027-01-01T04:00:00+08:00");
  });

  it("立春当刻换年：2027-02-04 立春前一分钟还是丙午，后一分钟是丁未", () => {
    const [, lichun] = jieInstants(2027);
    const before = flowAt(new Date(lichun!.at.getTime() - 120_000).toISOString());
    const after = flowAt(new Date(lichun!.at.getTime() + 120_000).toISOString());
    expect(before.year).toMatchObject({ ganzhi: "丙午", to: "2027-02-04" });
    expect(after.year).toMatchObject({ ganzhi: "丁未", from: "2027-02-04" });
    expect(before.month.ganzhi).toBe("辛丑");
    expect(after.month.ganzhi).toBe("壬寅");
  });
});

describe("T3-3 十二个节（2024 到 2026 年）：交节前后两分钟，流月、流年与独立算法一致", () => {
  const cases = [2024, 2025, 2026].flatMap((y) => jieInstants(y).map((j) => ({ y, ...j })));

  for (const j of cases) {
    it(`${j.y} 年${j.name}`, () => {
      const before = flowAt(new Date(j.at.getTime() - 120_000).toISOString());
      const after = flowAt(new Date(j.at.getTime() + 120_000).toISOString());
      const expectBefore = yearMonthPillarsAt(new Date(j.at.getTime() - 120_000));
      const expectAfter = yearMonthPillarsAt(new Date(j.at.getTime() + 120_000));
      expect(before.month.ganzhi).toBe(expectBefore.month);
      expect(after.month.ganzhi).toBe(expectAfter.month);
      expect(before.year.ganzhi).toBe(expectBefore.year);
      expect(after.year.ganzhi).toBe(expectAfter.year);
      expect(before.month.ganzhi).not.toBe(after.month.ganzhi);
      // 交节后的一刻：本月起日就是交节日；交节前的一刻：下一月的起日就是交节日
      expect(after.month.from).toBe(fmt(shanghaiParts(j.at)));
      expect(before.month.to).toBe(fmt(shanghaiParts(j.at)));
      expect(after.month.from <= fmt(shanghaiParts(new Date(j.at.getTime() + 120_000)))).toBe(true);
      if (j.name === "立春") {
        expect(before.year.ganzhi).not.toBe(after.year.ganzhi);
        expect(after.year.from).toBe(fmt(shanghaiParts(j.at)));
        expect(before.year.to).toBe(fmt(shanghaiParts(j.at)));
      } else {
        expect(before.year.ganzhi).toBe(after.year.ganzhi);
      }
    });
  }
});

describe("T3-3 随机时刻与独立算法一致，起止日包住 asOf", () => {
  it("2000 到 2035 年间 600 个确定性随机时刻", () => {
    let seed = 20261210;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const lo = Date.UTC(2000, 0, 1);
    const span = Date.UTC(2035, 0, 1) - lo;
    let checked = 0;
    for (let i = 0; i < 600; i++) {
      const at = new Date(lo + Math.floor(rand() * span));
      const year = shanghaiParts(at).year;
      const near = [year - 1, year, year + 1].flatMap((y) => jieInstants(y)).some((j) => Math.abs(j.at.getTime() - at.getTime()) < 180_000);
      if (near) continue;
      const f = flowAt(at.toISOString());
      const exp = yearMonthPillarsAt(at);
      expect(f.year.ganzhi, at.toISOString()).toBe(exp.year);
      expect(f.month.ganzhi, at.toISOString()).toBe(exp.month);
      const today = fmt(shanghaiParts(at));
      expect(f.year.from <= today && today <= f.year.to).toBe(true);
      expect(f.month.from <= today && today <= f.month.to).toBe(true);
      checked++;
    }
    expect(checked).toBeGreaterThan(590);
  });

  it("月流的起止之间恰好相隔一个节月（29 到 32 天），年流相隔 365 或 366 天", () => {
    const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
    for (let m = 0; m < 24; m++) {
      const f = flowAt(new Date(Date.UTC(2025, m, 15)).toISOString());
      expect(days(f.month.from, f.month.to)).toBeGreaterThanOrEqual(29);
      expect(days(f.month.from, f.month.to)).toBeLessThanOrEqual(32);
      expect([365, 366]).toContain(days(f.year.from, f.year.to));
    }
  });
});

describe("T3-3 流年流月的起止顺序与节名对应（十二节全年表）", () => {
  it("2025 年内每个月的月流起日，恰好是十二个节的交节日", () => {
    const starts = new Set<string>();
    for (let d = 0; d < 365; d += 3) {
      starts.add(flowAt(new Date(Date.UTC(2025, 0, 1 + d, 4)).toISOString()).month.from);
    }
    const expected = jieInstants(2025).map((j) => fmt(shanghaiParts(j.at)));
    for (const e of expected) expect(starts.has(e), e).toBe(true);
    expect(JIE).toHaveLength(12);
  });
});
