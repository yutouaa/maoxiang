import { afterEach, describe, expect, it } from "vitest";
import { checkReadingInvariants, readingRecordSchema, type ReadingRecord, type ReadingWriter, type StreamEvent } from "@/lib/contracts";
import { createMockReadingWriter } from "@/lib/platform/mocks/writer";
import { api, catInput, createOk, events, installRuntime, resetRuntime } from "./helpers/api";

afterEach(() => resetRuntime());

// 起盘时间是 NOW_ISO（2026-12-10，大雪之后、小寒之前）
const SAME_MONTH = "2026-12-20T04:00:00Z";
const NEXT_MONTH = "2027-01-20T04:00:00Z"; // 过了小寒
const NEXT_YEAR = "2027-02-10T04:00:00Z"; // 过了立春

async function record(id: string): Promise<ReadingRecord> {
  return readingRecordSchema.parse(await (await api.get("cat", id)).json());
}

async function generate(id: string) {
  const evs = await events(await api.reading("cat", id));
  return (evs.find((e) => e.type === "reading") as Extract<StreamEvent, { type: "reading" }>).data;
}

const section = (r: ReadingRecord["reading"], key: string) => r!.sections.find((s) => s.key === key)!;
const textOf = (r: ReadingRecord["reading"], key: string) => section(r, key).blocks.map((b) => b.text).join("");

function counting() {
  const inner = createMockReadingWriter();
  const calls: { rulesOnly?: string }[] = [];
  const writer: ReadingWriter = {
    write(ctx) {
      calls.push({ rulesOnly: ctx.rulesOnly });
      return inner.write(ctx);
    },
  };
  return { writer, calls };
}

describe("流年流月按现在算", () => {
  it("同一个节气里：盘面与解读原样", async () => {
    const h = installRuntime();
    const { id } = await createOk("cat", catInput());
    await generate(id);
    const before = await record(id);
    h.clock.set(SAME_MONTH);
    const after = await record(id);
    expect(after.chart.flow.month).toEqual(before.chart.flow.month);
    expect(after.reading).toEqual(before.reading);
  });

  it("换了月：盘面给新的流月，只有「本月」一节换成规则版；不再调模型", async () => {
    const { writer, calls } = counting();
    const h = installRuntime({ writer });
    const { id } = await createOk("cat", catInput());
    await generate(id);
    const before = await record(id);
    h.clock.set(NEXT_MONTH);
    const after = await record(id);
    expect(after.chart.flow.month.ganzhi).not.toBe(before.chart.flow.month.ganzhi);
    expect(after.chart.flow.year).toEqual(before.chart.flow.year);
    expect(textOf(after.reading, "month")).toContain("节气已换");
    expect(textOf(after.reading, "month")).toContain(after.chart.flow.month.ganzhi);
    for (const key of ["overview", "face", "year"]) expect(section(after.reading, key)).toEqual(section(before.reading, key));
    expect(checkReadingInvariants(after.reading!)).toEqual([]);
    // 第一次是生成，之后都是 rulesOnly
    expect(calls.map((c) => c.rulesOnly)).toEqual([undefined, "budget"]);
    // 再 POST 一次是重放，给同样的换过的内容
    expect(await generate(id)).toEqual(after.reading);
  });

  it("过了立春：「今年」「本月」两节都换", async () => {
    const h = installRuntime();
    const { id } = await createOk("cat", catInput());
    await generate(id);
    const before = await record(id);
    h.clock.set(NEXT_YEAR);
    const after = await record(id);
    expect(after.chart.flow.year.ganzhi).not.toBe(before.chart.flow.year.ganzhi);
    expect(textOf(after.reading, "year")).toContain("立春已过");
    expect(textOf(after.reading, "month")).toContain("节气已换");
    expect(section(after.reading, "overview")).toEqual(section(before.reading, "overview"));
  });

  it("上个月起的草稿这个月才生成：按现在的流月写，之后不当作过期", async () => {
    const h = installRuntime();
    const { id } = await createOk("cat", catInput());
    h.clock.set(NEXT_MONTH);
    const draft = await record(id);
    expect(draft.status).toBe("draft");
    const reading = await generate(id);
    expect(textOf(reading, "month")).not.toContain("节气已换");
    const done = await record(id);
    expect(done.chart.flow.month).toEqual(draft.chart.flow.month);
    expect(done.reading).toEqual(reading);
  });
});

describe("解读生成中", () => {
  it("不接受改面相：写出来的解读要和页面上的面相一致", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const inner = createMockReadingWriter();
    installRuntime({
      writer: {
        async *write(ctx) {
          await gate;
          yield* inner.write(ctx);
        },
      },
    });
    const { id } = await createOk("cat", catInput());
    const stream = await api.reading("cat", id);
    const pending = events(stream);
    const res = await api.features("cat", id, { features: [{ feature: "毛色", value: "纯白" }] });
    expect(res.status).toBe(409);
    release();
    await pending;
  });
});
