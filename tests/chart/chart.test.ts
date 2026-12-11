import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ChartInputError, ENGINE_VERSION, MASKED_KEYS, computeFlow, isChartInputError } from "../../lib/chart";
import { type Birth, type ChartJSON, type Clock, fixedClock } from "../../lib/contracts";
import { type PartialInput as ChartInput, compute } from "./helpers";

const CLOCK = fixedClock("2026-12-10T09:58:10Z"); // 北京时间 2026-12-10 17:58:10
const input = (birth: Birth, species = "testsp"): ChartInput => ({ species, birth });

const SAMPLE_BIRTHS: Birth[] = [
  { mode: "exact", year: 2024, month: 2, day: 4 },
  { mode: "exact", year: 2019, month: 11, day: 8 },
  { mode: "year_month", year: 2023, month: 6, adoption: { year: 2023, month: 9, day: 12 } },
  { mode: "adoption", year: 2025, month: 12, day: 7 },
];

describe("引擎版本", () => {
  it("输出里的版本号等于 node_modules 里实际安装的 tyme4ts", () => {
    const pkg = JSON.parse(
      readFileSync(path.join(process.cwd(), "node_modules", "tyme4ts", "package.json"), "utf8"),
    ) as { version: string };
    expect(ENGINE_VERSION).toBe(pkg.version);
    expect(compute(input(SAMPLE_BIRTHS[0]!), CLOCK).engine).toEqual({ name: "tyme4ts", version: "1.5.6" });
  });

  it("package.json 把 tyme4ts 固定在精确版本，不带 ^ 或 ~", () => {
    const pkg = JSON.parse(readFileSync(path.join(process.cwd(), "package.json"), "utf8")) as {
      dependencies: Record<string, string>;
    };
    expect(pkg.dependencies.tyme4ts).toBe("1.5.6");
  });
});

describe("确定性", () => {
  it("同一输入重复调用 100 次，结果逐字节一致", () => {
    for (const birth of SAMPLE_BIRTHS) {
      const first = JSON.stringify(compute(input(birth), CLOCK));
      for (let i = 0; i < 100; i++) {
        expect(JSON.stringify(compute(input(birth), CLOCK))).toBe(first);
      }
    }
  });

  it("不修改传入的输入对象", () => {
    const birth: Birth = { mode: "year_month", year: 2023, month: 6, adoption: { year: 2023, month: 9, day: 12 } };
    const snapshot = JSON.stringify(birth);
    compute(input(birth), CLOCK);
    expect(JSON.stringify(birth)).toBe(snapshot);
  });

  it("两次返回的是互相独立的对象（改一份不影响另一份）", () => {
    const a = compute(input(SAMPLE_BIRTHS[0]!), CLOCK);
    const b = compute(input(SAMPLE_BIRTHS[0]!), CLOCK);
    a.masked.push("x");
    a.warnings.push("x");
    expect(b.masked).toEqual([...MASKED_KEYS]);
    expect(b.warnings).not.toContain("x");
  });
});

describe("服务器时区不影响结果（验收 5）", () => {
  const ZONES = ["UTC", "Asia/Shanghai", "America/Los_Angeles", "Pacific/Auckland", "Asia/Kolkata"];
  // 取一个北京时间已跨日、UTC 还没跨日的时钟，最容易暴露时区依赖
  const CLOCKS = ["2026-12-10T09:58:10Z", "2026-12-31T16:30:00Z", "2027-02-03T20:00:00Z"].map(fixedClock);

  function snapshot(): string {
    const out: unknown[] = [];
    for (const clock of CLOCKS) {
      for (const birth of SAMPLE_BIRTHS) {
        out.push(compute(input(birth), clock));
      }
    }
    return JSON.stringify(out);
  }

  it("切换进程时区后，输出逐字节相同", () => {
    const original = process.env.TZ;
    try {
      process.env.TZ = "UTC";
      const baseline = snapshot();
      for (const tz of ZONES) {
        process.env.TZ = tz;
        expect(snapshot(), tz).toBe(baseline);
      }
      // 注意：Windows 上改 process.env.TZ 不一定改变进程时区，所以这里不断言「时区确实切换过」；
      // 与时区无关由下面的静态检查兜底（源码里不出现任何本地时区的日期接口）。
    } finally {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    }
  });

  it("源码里没有本地时区、系统时钟、区域设置相关的日期接口", () => {
    const dir = path.join(process.cwd(), "lib", "chart");
    // getMonth、getDay 与 tyme4ts 的同名方法重名：只允许出现在封装 tyme4ts 的 calendar.ts 里
    const banned = [
      /\.get(?:FullYear|Date|Hours|Minutes|Seconds|Milliseconds|TimezoneOffset)\(/,
      /\.set(?:FullYear|Month|Date|Hours|Minutes|Seconds|Milliseconds)\(/,
      /Date\.now\(/,
      /new Date\(\)/,
      /toLocale\w*\(|Intl\./,
    ];
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThanOrEqual(10);
    for (const file of files) {
      const text = readFileSync(path.join(dir, file), "utf8");
      for (const re of banned) expect(text.match(re), `${file}: ${re}`).toBeNull();
      if (file !== "calendar.ts") {
        expect(text.match(/\.get(?:Month|Day)\(/), `${file}: getMonth/getDay`).toBeNull();
      }
    }
  });

  it("北京时间已是次日而 UTC 还是前一天时，「今天」取北京时间", () => {
    // 2026-12-10 16:30 UTC = 北京时间 2026-12-11 00:30，此时 2026-12-11 的日期不算未来
    const clock = fixedClock("2026-12-10T16:30:00Z");
    expect(() => compute(input({ mode: "exact", year: 2026, month: 12, day: 11 }), clock)).not.toThrow();
    // 而 UTC 的 2026-12-10 09:00 时，北京时间是当天 17:00，12-11 仍是未来
    expect(() => compute(input({ mode: "exact", year: 2026, month: 12, day: 11 }), CLOCK)).toThrow(ChartInputError);
  });
});

describe("无时柱（验收 3）", () => {
  type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

  function collectKeys(v: Json, trail: string[] = [], out: string[] = []): string[] {
    if (Array.isArray(v)) v.forEach((x, i) => collectKeys(x, [...trail, String(i)], out));
    else if (v !== null && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        out.push([...trail, k].join("."));
        collectKeys(x, [...trail, k], out);
      }
    }
    return out;
  }

  function collectStrings(v: Json, out: string[] = []): string[] {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach((x) => collectStrings(x, out));
    else if (v !== null && typeof v === "object") Object.values(v).forEach((x) => collectStrings(x, out));
    return out;
  }

  for (const birth of SAMPLE_BIRTHS) {
    it(`${birth.mode}：时柱为 null，JSON 里没有任何其他含 hour 的键`, () => {
      const c = compute(input(birth), CLOCK);
      expect(c.pillars.hour).toBeNull();
      const json = JSON.parse(JSON.stringify(c)) as Json;
      const keys = collectKeys(json);
      expect(keys.filter((k) => /hour/i.test(k))).toEqual(["pillars.hour"]);
      // 文字里（说明、提醒，不含 masked 键名）也不出现时柱
      const rest = Object.fromEntries(Object.entries(JSON.parse(JSON.stringify(c)) as Record<string, Json>).filter(([k]) => k !== "masked"));
      expect(collectStrings(rest as Json).filter((s) => s.includes("时柱"))).toEqual([]);
    });
  }

  it("masked 列出被屏蔽的断语键，且都以时柱相关为由", () => {
    const c = compute(input(SAMPLE_BIRTHS[0]!), CLOCK);
    expect(c.masked).toEqual([...MASKED_KEYS]);
    expect(c.masked.length).toBeGreaterThan(0);
    expect(new Set(c.masked).size).toBe(c.masked.length);
  });
});

describe("输入校验（中文错误信息）", () => {
  const bad: { name: string; input: unknown; code: string }[] = [
    { name: "2 月 30 日", input: input({ mode: "exact", year: 2024, month: 2, day: 30 }), code: "invalid_date" },
    { name: "13 月", input: input({ mode: "exact", year: 2024, month: 13, day: 1 }), code: "invalid_date" },
    { name: "非闰年 2 月 29 日", input: input({ mode: "exact", year: 2023, month: 2, day: 29 }), code: "invalid_date" },
    { name: "小数日期", input: input({ mode: "exact", year: 2024, month: 2, day: 3.5 }), code: "invalid_input" },
    { name: "未来日期（明天）", input: input({ mode: "exact", year: 2026, month: 12, day: 11 }), code: "future_date" },
    { name: "未来年份", input: input({ mode: "exact", year: 2027, month: 1, day: 1 }), code: "future_date" },
    { name: "早于 1900 年", input: input({ mode: "exact", year: 1899, month: 12, day: 31 }), code: "out_of_range" },
    { name: "到家日在未来", input: input({ mode: "adoption", year: 2026, month: 12, day: 11 }), code: "adoption_in_future" },
    { name: "到家日不是真实日期", input: input({ mode: "adoption", year: 2025, month: 4, day: 31 }), code: "invalid_date" },
    { name: "只知年月：未来月份", input: input({ mode: "year_month", year: 2027, month: 1, adoption: { year: 2026, month: 5, day: 1 } }), code: "future_date" },
    { name: "只知年月：本年之后的月份", input: input({ mode: "year_month", year: 2026, month: 12 + 1, adoption: { year: 2026, month: 5, day: 1 } }), code: "invalid_date" },
    { name: "只知年月：月份 0", input: input({ mode: "year_month", year: 2025, month: 0, adoption: { year: 2025, month: 5, day: 1 } }), code: "invalid_date" },
    { name: "只知年月：缺到家日", input: input({ mode: "year_month", year: 2025, month: 3 } as unknown as Birth), code: "invalid_input" },
    { name: "只知年月：到家日早于出生年月", input: input({ mode: "year_month", year: 2025, month: 6, adoption: { year: 2025, month: 5, day: 31 } }), code: "adoption_before_birth" },
    { name: "只知年月：到家日在未来", input: input({ mode: "year_month", year: 2025, month: 6, adoption: { year: 2026, month: 12, day: 11 } }), code: "adoption_in_future" },
    { name: "未知生日模式", input: input({ mode: "lunar", year: 2025, month: 1, day: 1 } as unknown as Birth), code: "invalid_input" },
    { name: "缺生日", input: { species: "testsp" }, code: "invalid_input" },
    { name: "缺物种", input: { birth: { mode: "exact", year: 2024, month: 2, day: 3 } }, code: "invalid_input" },
    { name: "空物种", input: input({ mode: "exact", year: 2024, month: 2, day: 3 }, ""), code: "invalid_input" },
  ];

  for (const row of bad) {
    it(`${row.name} → ${row.code}`, () => {
      let error: unknown;
      try {
        compute(row.input as ChartInput, CLOCK);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(ChartInputError);
      expect((error as ChartInputError).code).toBe(row.code);
      expect((error as ChartInputError).message).toMatch(/[一-龥]/);
    });
  }

  it("isChartInputError 按 name 与 code 判断，不依赖 instanceof（生产构建里同一个类可能有多份）", () => {
    let error: unknown;
    try {
      compute(input({ mode: "exact", year: 2024, month: 2, day: 30 }), CLOCK);
    } catch (e) {
      error = e;
    }
    expect(isChartInputError(error)).toBe(true);
    // 另一份「同名的类」也认得出来
    const clone = Object.assign(new Error("x"), { name: "ChartInputError", code: "invalid_date" });
    expect(clone instanceof ChartInputError).toBe(false);
    expect(isChartInputError(clone)).toBe(true);
    expect(isChartInputError(new Error("x"))).toBe(false);
    expect(isChartInputError(new TypeError("x"))).toBe(false);
    expect(isChartInputError("ChartInputError")).toBe(false);
    expect(isChartInputError(null)).toBe(false);
  });

  it("今天出生、到家日是今天都合法；到家日与出生年月同月合法", () => {
    expect(() => compute(input({ mode: "exact", year: 2026, month: 12, day: 10 }), CLOCK)).not.toThrow();
    expect(() => compute(input({ mode: "adoption", year: 2026, month: 12, day: 10 }), CLOCK)).not.toThrow();
    expect(() =>
      compute(input({ mode: "year_month", year: 2025, month: 6, adoption: { year: 2025, month: 6, day: 1 } }), CLOCK),
    ).not.toThrow();
  });

  it("时钟给出无效时间时直接报错，不会悄悄产出错误的流年", () => {
    const broken: Clock = { now: () => new Date(Number.NaN) };
    expect(() => compute(input(SAMPLE_BIRTHS[0]!), broken)).toThrow(TypeError);
  });
});

describe("隐私与字段", () => {
  it("输出里不含猫名、性别、出生或到家日期明文以外的输入（引擎只收 species 与 birth）", () => {
    const full = { species: "testsp", name: "奶茶", sex: "female", birth: SAMPLE_BIRTHS[2]! } as unknown as ChartInput;
    const text = JSON.stringify(compute(full, CLOCK));
    expect(text).not.toContain("奶茶");
    expect(text).not.toContain("female");
  });

  it("提醒与说明里不回显用户填写的完整日期", () => {
    const c = compute(input({ mode: "year_month", year: 2023, month: 6, adoption: { year: 2023, month: 9, day: 12 } }), CLOCK);
    const text = JSON.stringify([c.warnings, c.pillars]);
    expect(text).not.toContain("2023-09-12");
    expect(text).not.toContain("2023年9月12日");
  });

  it("species 原样透传，schemaVersion 为 1", () => {
    const c = compute(input(SAMPLE_BIRTHS[0]!, "anything-else"), CLOCK);
    expect(c.species).toBe("anything-else");
    expect(c.schemaVersion).toBe(1);
  });

  it("顶层字段与附录 A 契约一致", () => {
    const c: ChartJSON = compute(input(SAMPLE_BIRTHS[0]!), CLOCK);
    expect(Object.keys(c)).toEqual([
      "schemaVersion", "species", "engine", "mode", "pillars", "dayMaster",
      "elements", "boundary", "flow", "masked", "warnings",
    ]);
    expect(Object.keys(c.pillars)).toEqual(["year", "month", "day", "hour"]);
    expect(Object.keys(c.flow)).toEqual(["asOf", "year", "month"]);
    expect(Object.keys(c.flow.year)).toEqual(["ganzhi", "tenGod", "relations", "from", "to"]);
    expect(c.boundary.assumption).toBe("noon");
    expect(computeFlow(c, CLOCK)).toEqual(c.flow);
  });
});

describe("性能（验收 6）", () => {
  it("computeChart（含流年流月）p95 小于 50 ms", () => {
    const times: number[] = [];
    // 预热一次，避免把模块首次加载计入
    compute(input(SAMPLE_BIRTHS[0]!), CLOCK);
    for (let i = 0; i < 400; i++) {
      const birth: Birth = { mode: "exact", year: 1995 + (i % 30), month: 1 + (i % 12), day: 1 + (i % 28) };
      const t0 = performance.now();
      compute(input(birth), CLOCK);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.floor(times.length * 0.95)]!;
    expect(p95).toBeLessThan(50);
  });
});
