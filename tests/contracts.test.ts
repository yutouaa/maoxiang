import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  NdjsonEventParser,
  ProtocolError,
  TOP_LEVEL_CONTRACTS,
  checkEventSequence,
  checkPetInputAgainstClock,
  checkReadingInvariants,
  chartSchema,
  encodeEvent,
  loreEntrySchema,
  parseEventLine,
  petInputSchema,
  quotedSpans,
  readEventStream,
  readingSchema,
  resultPath,
  streamEventSchema,
  todayInShanghai,
  type StreamEvent,
} from "@/lib/contracts";
import { catFixtures } from "@/fixtures";
import { readFixtureEvents } from "@/fixtures/node";

const baseInput = {
  schemaVersion: 1,
  species: "cat",
  name: "雪团",
  sex: "female",
  birth: { mode: "exact", year: 2021, month: 6, day: 15 },
} as const;

describe("所有顶层契约都带 species 与 schemaVersion", () => {
  for (const [name, schema] of Object.entries(TOP_LEVEL_CONTRACTS)) {
    it(name, () => {
      const shape = (schema as unknown as { shape: Record<string, unknown> }).shape;
      expect(shape, `${name} 缺少 schemaVersion`).toHaveProperty("schemaVersion");
      expect(shape, `${name} 缺少 species`).toHaveProperty("species");
    });
  }
});

describe("PetInput 结构校验", () => {
  it("接受三种生日模式", () => {
    expect(petInputSchema.safeParse(baseInput).success).toBe(true);
    expect(
      petInputSchema.safeParse({
        ...baseInput,
        birth: { mode: "year_month", year: 2023, month: 3, adoption: { year: 2023, month: 5, day: 20 } },
      }).success,
    ).toBe(true);
    expect(petInputSchema.safeParse({ ...baseInput, birth: { mode: "adoption", year: 2024, month: 2, day: 4 } }).success).toBe(true);
  });

  it("只知年月时必须给到家日", () => {
    const r = petInputSchema.safeParse({ ...baseInput, birth: { mode: "year_month", year: 2023, month: 3 } });
    expect(r.success).toBe(false);
  });

  it("日期必须真实存在（含闰年）", () => {
    expect(petInputSchema.safeParse({ ...baseInput, birth: { mode: "exact", year: 2023, month: 2, day: 29 } }).success).toBe(false);
    expect(petInputSchema.safeParse({ ...baseInput, birth: { mode: "exact", year: 2024, month: 2, day: 29 } }).success).toBe(true);
    expect(petInputSchema.safeParse({ ...baseInput, birth: { mode: "exact", year: 2023, month: 4, day: 31 } }).success).toBe(false);
  });

  it("名字：去空白、1 到 12 个字（按码点）、不含控制字符", () => {
    expect(petInputSchema.parse({ ...baseInput, name: "  雪团 " }).name).toBe("雪团");
    expect(petInputSchema.safeParse({ ...baseInput, name: "   " }).success).toBe(false);
    expect(petInputSchema.safeParse({ ...baseInput, name: "一二三四五六七八九十甲乙" }).success).toBe(true);
    expect(petInputSchema.safeParse({ ...baseInput, name: "一二三四五六七八九十甲乙丙" }).success).toBe(false);
    expect(petInputSchema.safeParse({ ...baseInput, name: "雪\n团" }).success).toBe(false);
    // 12 个码点的 emoji 也算 12
    expect(petInputSchema.safeParse({ ...baseInput, name: "😺".repeat(12) }).success).toBe(true);
    expect(petInputSchema.safeParse({ ...baseInput, name: "😺".repeat(13) }).success).toBe(false);
  });

  it("严格对象：多余字段与错误的 schemaVersion、物种格式都拒绝", () => {
    expect(petInputSchema.safeParse({ ...baseInput, extra: 1 }).success).toBe(false);
    expect(petInputSchema.safeParse({ ...baseInput, schemaVersion: 2 }).success).toBe(false);
    expect(petInputSchema.safeParse({ ...baseInput, species: "Cat!" }).success).toBe(false);
    expect(petInputSchema.safeParse({ ...baseInput, sex: "x" }).success).toBe(false);
  });
});

describe("与时钟有关的输入规则", () => {
  const parse = (birth: unknown) => petInputSchema.parse({ ...baseInput, birth });
  const now = new Date("2026-12-10T02:00:00Z"); // 上海 2026-12-10 10:00

  it("未来日期拒绝，今天可以", () => {
    expect(checkPetInputAgainstClock(parse({ mode: "exact", year: 2026, month: 12, day: 10 }), now)).toEqual([]);
    const issues = checkPetInputAgainstClock(parse({ mode: "exact", year: 2026, month: 12, day: 11 }), now);
    expect(issues.map((i) => i.code)).toEqual(["future_date"]);
  });

  it("到家日不得晚于今天；只知年月时到家日不得早于出生月", () => {
    expect(checkPetInputAgainstClock(parse({ mode: "adoption", year: 2027, month: 1, day: 1 }), now).map((i) => i.code)).toEqual([
      "adoption_in_future",
    ]);
    const ym = (adoption: { year: number; month: number; day: number }) =>
      parse({ mode: "year_month", year: 2023, month: 3, adoption });
    expect(checkPetInputAgainstClock(ym({ year: 2023, month: 3, day: 1 }), now)).toEqual([]);
    expect(checkPetInputAgainstClock(ym({ year: 2023, month: 2, day: 28 }), now).map((i) => i.code)).toEqual(["adoption_before_birth"]);
    expect(checkPetInputAgainstClock(ym({ year: 2027, month: 1, day: 1 }), now).map((i) => i.code)).toEqual(["adoption_in_future"]);
  });

  it("出生年月晚于本月拒绝", () => {
    const input = parse({ mode: "year_month", year: 2027, month: 1, adoption: { year: 2027, month: 1, day: 2 } });
    expect(checkPetInputAgainstClock(input, now).map((i) => i.code)).toContain("future_date");
  });

  it("按 Asia/Shanghai 取今天，与服务器时区无关", () => {
    // UTC 2026-12-10 17:00 在上海已是 2026-12-11 01:00
    expect(todayInShanghai(new Date("2026-12-10T17:00:00Z"))).toEqual({ year: 2026, month: 12, day: 11 });
    expect(todayInShanghai(new Date("2026-12-10T15:59:59Z"))).toEqual({ year: 2026, month: 12, day: 10 });
  });
});

describe("盘面契约", () => {
  const chart = catFixtures.exact.chart;

  it("hour 恒为 null，不能出现时柱衍生字段", () => {
    expect(chartSchema.safeParse(chart).success).toBe(true);
    expect(chartSchema.safeParse({ ...chart, pillars: { ...chart.pillars, hour: chart.pillars.day } }).success).toBe(false);
    expect(chartSchema.safeParse({ ...chart, hourPillar: "x" }).success).toBe(false);
  });

  it("干支、十神格式受限", () => {
    const bad = structuredClone(chart);
    bad.pillars.year.ganzhi = "甲甲";
    expect(chartSchema.safeParse(bad).success).toBe(false);
    const bad2 = structuredClone(chart) as unknown as { pillars: { year: { tenGod: string } } };
    bad2.pillars.year.tenGod = "偏官";
    expect(chartSchema.safeParse(bad2).success).toBe(false);
  });
});

describe("古籍条目契约", () => {
  it("猫苑 109 条与猫乘 27 条全部通过，且 quote 原样保留", () => {
    const dir = path.join(process.cwd(), "species", "cat", "lore");
    let total = 0;
    for (const file of ["03-条目-猫苑.json", "03-条目-猫乘.json"]) {
      const raw = JSON.parse(readFileSync(path.join(dir, file), "utf8")) as { id: string; quote: string }[];
      for (const entry of raw) {
        const parsed = loreEntrySchema.parse({ ...entry, species: "cat" });
        expect(parsed.quote).toBe(entry.quote);
        total += 1;
      }
    }
    expect(total).toBe(136);
  });
});

describe("解读契约与引文不变式", () => {
  const reading = catFixtures.exact.reading;

  it("样例通过，且「」引文逐字等于 citations 里的 quote", () => {
    expect(readingSchema.safeParse(reading).success).toBe(true);
    expect(checkReadingInvariants(reading)).toEqual([]);
  });

  it("推演块不能带引文，古籍块必须带引文，不能引用不存在的条文", () => {
    const bad1 = structuredClone(reading);
    bad1.sections[0].blocks[0].citeIds = [reading.citations[0].id];
    expect(readingSchema.safeParse(bad1).success).toBe(false);

    const bad2 = structuredClone(reading);
    bad2.sections[1].blocks[0].citeIds = [];
    expect(readingSchema.safeParse(bad2).success).toBe(false);

    const bad3 = structuredClone(reading);
    bad3.sections[1].blocks[0].citeIds = ["nope-001"];
    expect(readingSchema.safeParse(bad3).success).toBe(false);
  });

  it("generatedBy 与 degradedReason 必须一致", () => {
    expect(readingSchema.safeParse({ ...reading, degradedReason: "timeout" }).success).toBe(false);
    expect(readingSchema.safeParse({ ...catFixtures.exact.readingDegraded, degradedReason: null }).success).toBe(false);
    expect(readingSchema.safeParse(catFixtures.exact.readingDegraded).success).toBe(true);
  });

  it("不变式能发现改写过的引文、残留占位符与推演块里的「」", () => {
    const altered = structuredClone(reading);
    altered.sections[1].blocks[0].text = altered.sections[1].blocks[0].text.replace(/「.{2}/, "「错");
    expect(checkReadingInvariants(altered)).not.toEqual([]);

    const leaked = structuredClone(reading);
    leaked.sections[0].blocks[0].text += "〔引:maoyuan-maose-061〕";
    expect(checkReadingInvariants(leaked)).not.toEqual([]);

    const quotedDerived = structuredClone(reading);
    quotedDerived.sections[0].blocks[0].text += "「随意」";
    expect(checkReadingInvariants(quotedDerived)).not.toEqual([]);
  });

  it("quotedSpans 取出全部「」片段", () => {
    expect(quotedSpans("甲「一」乙「二三」丙")).toEqual(["一", "二三"]);
    expect(quotedSpans("没有")).toEqual([]);
  });
});

describe("事件流协议", () => {
  const events = readFixtureEvents(catFixtures.exact);

  it("样例事件逐个通过 schema，序列合规", () => {
    events.forEach((e) => expect(streamEventSchema.safeParse(e).success).toBe(true));
    expect(checkEventSequence(events)).toEqual([]);
    expect(checkEventSequence(readFixtureEvents(catFixtures.exact, "degraded"))).toEqual([]);
  });

  it("编码再解析得到同一事件", () => {
    for (const e of events) expect(parseEventLine(encodeEvent(e).trim())).toEqual(e);
  });

  it("增量解析器：任意切分都得到同样的事件，最后一行没有换行也能 flush", () => {
    const text = events.map(encodeEvent).join("").trimEnd();
    for (const size of [1, 3, 7, 50, 1000]) {
      const parser = new NdjsonEventParser();
      const got: StreamEvent[] = [];
      for (let i = 0; i < text.length; i += size) got.push(...parser.push(text.slice(i, i + size)));
      got.push(...parser.flush());
      expect(got).toEqual(events);
    }
  });

  it("readEventStream：字节流在多字节汉字中间被切开也能正确解码", async () => {
    const bytes = new TextEncoder().encode(events.map(encodeEvent).join(""));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 5) controller.enqueue(bytes.slice(i, i + 5));
        controller.close();
      },
    });
    const got: StreamEvent[] = [];
    for await (const e of readEventStream(stream)) got.push(e);
    expect(got).toEqual(events);
  });

  it("非法行抛 ProtocolError", () => {
    expect(() => parseEventLine("not json")).toThrow(ProtocolError);
    expect(() => parseEventLine('{"type":"delta","data":{"sectionKey":"zzz","text":"x"}}')).toThrow(ProtocolError);
    expect(() => parseEventLine('{"type":"unknown","data":{}}')).toThrow(ProtocolError);
  });

  it("文法检查：缺 lore、done 之后还有事件、降级后不是规则版、没有结束，都会被发现", () => {
    const [lore, firstDelta] = events;
    const reading = events.find((e) => e.type === "reading")!;
    const done = events.at(-1)!;
    expect(checkEventSequence([firstDelta, reading, done]).length).toBeGreaterThan(0);
    expect(checkEventSequence([lore, reading, done, firstDelta]).length).toBeGreaterThan(0);
    expect(checkEventSequence([lore, firstDelta]).join()).toContain("没有以 done 或 error 结束");
    const degradedThenLlm: StreamEvent[] = [lore, { type: "degraded", data: { reason: "timeout", fallback: "rules" } }, reading, done];
    expect(checkEventSequence(degradedThenLlm).join()).toContain("必须是规则版");
    const rulesWithoutDegraded: StreamEvent[] = [
      lore,
      { type: "reading", data: catFixtures.exact.readingDegraded },
      done,
    ];
    expect(checkEventSequence(rulesWithoutDegraded).join()).toContain("没有先发 degraded");
    expect(checkEventSequence([lore, { type: "error", data: { code: "internal", message: "出错了" } }])).toEqual([]);
  });

  it("shareUrl 约定", () => {
    expect(resultPath("cat", "abc")).toBe("/cat/r/abc");
    const done = events.at(-1)!;
    expect(done.type === "done" && done.data.shareUrl).toBe(resultPath("cat", catFixtures.exact.id));
  });
});
