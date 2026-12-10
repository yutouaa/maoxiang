import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ModelError,
  checkEventSequence,
  checkReadingInvariants,
  featuresSchema,
  type ReadingEvent,
  type ReadingWriter,
  type StreamEvent,
  type VisionAdapter,
} from "@/lib/contracts";
import type { Admission, BudgetBreaker, RequestGuard } from "@/lib/platform/guards";
import { buildFallbackReading } from "@/lib/platform/fallback-reading";
import { createMockReadingWriter } from "@/lib/platform/mocks/writer";
import { api, catInput, createOk, events, fakeJpeg, installRuntime, resetRuntime } from "./helpers/api";

afterEach(() => resetRuntime());

type ReadingEv = Extract<StreamEvent, { type: "reading" }>;
const readingOf = (evs: StreamEvent[]) => (evs.find((e) => e.type === "reading") as ReadingEv | undefined)?.data;
const degradedOf = (evs: StreamEvent[]) => evs.find((e) => e.type === "degraded");

/** 任何故障都必须得到：200、合文法的事件流、通过不变式的规则版解读，并且记录落库为 ready。 */
async function expectDegraded(writer: ReadingWriter, reason: string) {
  const h = installRuntime({ writer });
  const { id } = await createOk("cat", catInput());
  await api.features("cat", id, { features: [{ feature: "眼色", value: "金" }] });
  const res = await api.reading("cat", id);
  expect(res.status).toBe(200);
  const evs = await events(res);
  expect(checkEventSequence(evs)).toEqual([]);
  expect(degradedOf(evs)).toEqual({ type: "degraded", data: { reason, fallback: "rules" } });
  const reading = readingOf(evs);
  expect(reading?.generatedBy).toBe("rules");
  expect(reading?.degradedReason).toBe(reason);
  expect(checkReadingInvariants(reading!)).toEqual([]);
  expect(reading!.citations.length).toBeGreaterThan(0); // 盘面加条文都在
  const rec = await (await api.get("cat", id)).json();
  expect(rec.status).toBe("ready");
  expect(h.logs.join("\n")).not.toContain("雪团");
  return evs;
}

const goodReading = async (ctx: Parameters<ReadingWriter["write"]>[0]) =>
  buildFallbackReading(ctx, { generatedBy: "llm", degradedReason: null });

describe("解读故障：一律降级成盘面加条文，不返回 5xx", () => {
  it("写作器直接抛异常 → model_error", async () => {
    await expectDegraded({ write: () => (async function* (): AsyncGenerator<ReadingEvent> { throw new Error("写作器炸了"); })() }, "model_error");
  });

  it("写作器抛模型超时 → timeout", async () => {
    await expectDegraded({ write: () => (async function* (): AsyncGenerator<ReadingEvent> { throw new ModelError("timeout", "慢"); })() }, "timeout");
  });

  it("流到一半抛异常：先发过的 delta 之后跟 degraded 与规则版（客户端据此丢弃 delta）", async () => {
    const evs = await expectDegraded(
      {
        write: () =>
          (async function* (): AsyncGenerator<ReadingEvent> {
            yield { type: "delta", data: { sectionKey: "overview", text: "半截" } };
            throw new ModelError("stream_interrupted", "断了");
          })(),
      },
      "model_error",
    );
    expect(evs.map((e) => e.type)).toEqual(["lore", "delta", "degraded", "reading", "done"]);
  });

  it("写作器什么都没发就结束 → model_error", async () => {
    await expectDegraded({ write: () => (async function* (): AsyncGenerator<ReadingEvent> {})() }, "model_error");
  });

  it("写作器给的 reading 引文对不上原文（critic 没拦住）→ critic，兜底规则版", async () => {
    await expectDegraded(
      {
        async *write(ctx) {
          const r = await goodReading(ctx);
          r.sections[1].blocks[0].text = "观其相貌：「被篡改的引文」";
          yield { type: "reading", data: r };
        },
      },
      "critic",
    );
  });

  it("写作器给的 reading 不符合 schema → critic", async () => {
    await expectDegraded(
      {
        async *write(ctx) {
          const r = await goodReading(ctx);
          yield { type: "reading", data: { ...r, sections: [] } as never };
        },
      },
      "critic",
    );
  });

  it("写作器给了规则版 reading 却没先发 degraded（违反文法）→ 不信它，换成自己的规则版", async () => {
    await expectDegraded(
      {
        async *write(ctx) {
          yield { type: "reading", data: buildFallbackReading(ctx, { generatedBy: "rules", degradedReason: "timeout" }) };
        },
      },
      "critic",
    );
  });

  it("写作器发了不认识的事件 → model_error", async () => {
    await expectDegraded(
      {
        async *write() {
          yield { type: "mystery", data: {} } as never;
        },
      },
      "model_error",
    );
  });

  it("写作器自己降级（degraded 加规则版）：原样采用，原因保留", async () => {
    const h = installRuntime({
      writer: {
        async *write(ctx) {
          yield { type: "delta", data: { sectionKey: "overview", text: "x" } };
          yield { type: "degraded", data: { reason: "critic", fallback: "rules" } };
          yield { type: "reading", data: buildFallbackReading(ctx, { generatedBy: "rules", degradedReason: "critic" }) };
        },
      },
    });
    void h;
    const { id } = await createOk("cat", catInput());
    const evs = await events(await api.reading("cat", id));
    expect(checkEventSequence(evs)).toEqual([]);
    expect(readingOf(evs)?.degradedReason).toBe("critic");
  });

  it("写作器在 degraded 之后还发 delta：丢弃，不破坏文法", async () => {
    installRuntime({
      writer: {
        async *write(ctx) {
          yield { type: "degraded", data: { reason: "timeout", fallback: "rules" } };
          yield { type: "delta", data: { sectionKey: "overview", text: "迟到" } };
          yield { type: "reading", data: buildFallbackReading(ctx, { generatedBy: "rules", degradedReason: "timeout" }) };
        },
      },
    });
    const { id } = await createOk("cat", catInput());
    const evs = await events(await api.reading("cat", id));
    expect(checkEventSequence(evs)).toEqual([]);
    expect(evs.map((e) => e.type)).toEqual(["lore", "degraded", "reading", "done"]);
  });
});

describe("看图故障与预算", () => {
  it("看图适配器抛异常：照片当作质检不可用（失败即关闭），200，仍可手选", async () => {
    const vision: VisionAdapter = {
      analyze: async () => {
        throw new Error("看图炸了");
      },
    };
    installRuntime({ vision });
    const { id } = await createOk("cat", catInput());
    const res = await api.photo("cat", id, fakeJpeg());
    expect(res.status).toBe(200);
    const f = featuresSchema.parse(await res.json());
    expect(f.status).toBe("rejected");
    expect(f.quality?.reasons).toEqual(["check_unavailable"]);
    expect((await api.features("cat", id, { features: [{ feature: "眼色", value: "金" }] })).status).toBe(200);
  });

  it("看图适配器返回不合契约的东西：同样当作质检不可用", async () => {
    installRuntime({ vision: { analyze: async () => ({ nonsense: true }) as never } });
    const { id } = await createOk("cat", catInput());
    const f = featuresSchema.parse(await (await api.photo("cat", id, fakeJpeg())).json());
    expect(f.quality?.reasons).toEqual(["check_unavailable"]);
  });

  it("看图给出词表外的取值：丢弃，状态降为 partial", async () => {
    installRuntime({
      vision: {
        analyze: async (species) => ({
          schemaVersion: 1,
          species,
          status: "ok",
          quality: { isTarget: true, single: true, frontal: true, sharp: true, safe: true, reasons: [] },
          features: [
            { feature: "眼色", value: "金", confidence: 0.9, source: "model" },
            { feature: "眼色", value: "荧光绿", confidence: 0.9, source: "model" },
          ],
          model: { provider: "t", name: "t", promptVersion: "t" },
        }),
      },
    });
    const { id } = await createOk("cat", catInput());
    const f = featuresSchema.parse(await (await api.photo("cat", id, fakeJpeg())).json());
    expect(f.features.map((x) => x.value)).toEqual(["金"]);
    expect(f.status).toBe("partial");
  });

  it("每日预算用尽：解读走规则版（budget），照片质检失败即关闭且不调看图", async () => {
    const budget: BudgetBreaker = { tripped: () => true, record() {} };
    const analyze = vi.fn();
    installRuntime({ budget, vision: { analyze } });
    const { id } = await createOk("cat", catInput());
    const f = featuresSchema.parse(await (await api.photo("cat", id, fakeJpeg())).json());
    expect(f.quality?.reasons).toEqual(["check_unavailable"]);
    expect(analyze).not.toHaveBeenCalled();

    const evs = await events(await api.reading("cat", id));
    expect(checkEventSequence(evs)).toEqual([]);
    expect(degradedOf(evs)).toEqual({ type: "degraded", data: { reason: "budget", fallback: "rules" } });
    expect(readingOf(evs)?.generatedBy).toBe("rules");
  });

  it("排盘引擎自身出错是唯一的 5xx（确定性代码的缺陷，不是外部故障），且不泄露内部细节", async () => {
    installRuntime({
      chart: {
        computeChart: () => {
          throw new Error("内部细节 secret-path");
        },
        computeFlow: () => {
          throw new Error("x");
        },
      },
    });
    const res = await api.create("cat", catInput());
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).toContain("internal");
    expect(text).not.toContain("secret-path");
  });
});

function guardWith(handler: (kind: string) => Admission, released: string[]): RequestGuard {
  return {
    admit(kind) {
      const a = handler(kind);
      return a.ok ? { ok: true, release: () => released.push(kind) } : a;
    },
  };
}

describe("限流、并发与取消", () => {
  it("准入被拒：429 与 Retry-After，错误体是约定的形状", async () => {
    installRuntime({ guard: guardWith(() => ({ ok: false, retryAfterSec: 42.2 }), []) });
    const res = await api.create("cat", catInput());
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("43");
    expect((await res.json()).error.code).toBe("rate_limited");
  });

  it("名额在请求结束时释放：创建、照片、解读流（含重放之外的完整流）", async () => {
    const released: string[] = [];
    installRuntime({ guard: guardWith(() => ({ ok: true, release() {} }), released) });
    const { id } = await createOk("cat", catInput());
    await api.photo("cat", id, fakeJpeg());
    await events(await api.reading("cat", id));
    expect(released).toEqual(["create", "photo", "reading"]);
    // 重放不占名额
    await events(await api.reading("cat", id));
    expect(released).toEqual(["create", "photo", "reading"]);
  });

  it("同一条记录同时生成：第二个请求 409；第一个结束后记录已完成，再请求就是重放", async () => {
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
    const first = await api.reading("cat", id);
    const firstEvents = events(first);
    const second = await api.reading("cat", id);
    expect(second.status).toBe(409);
    expect((await second.json()).error.code).toBe("conflict");
    release();
    expect(checkEventSequence(await firstEvents)).toEqual([]);
    const third = await events(await api.reading("cat", id));
    expect(third.map((e) => e.type)).toEqual(["lore", "reading", "done"]);
  });

  it("客户端中途断开：写作器被收尾且收到取消信号，锁与名额释放，记录仍是草稿，之后可重新生成", async () => {
    const released: string[] = [];
    const closed: { aborted: boolean | undefined }[] = [];
    const inner = createMockReadingWriter({ chunkSize: 2 });
    let slow = true;
    installRuntime({
      guard: guardWith(() => ({ ok: true, release() {} }), released),
      writer: {
        async *write(ctx) {
          if (!slow) return yield* inner.write(ctx);
          try {
            for (let i = 0; i < 100; i++) {
              yield { type: "delta", data: { sectionKey: "overview", text: "字" } };
              await new Promise((r) => setTimeout(r, 5));
            }
          } finally {
            closed.push({ aborted: ctx.signal?.aborted });
          }
        },
      },
    });
    const { id } = await createOk("cat", catInput());
    const res = await api.reading("cat", id);
    const reader = res.body!.getReader();
    await reader.read(); // lore
    await reader.read(); // 第一个 delta
    await reader.cancel();
    await new Promise((r) => setTimeout(r, 40));
    expect(closed).toEqual([{ aborted: true }]);
    expect(released).toContain("reading");
    expect((await (await api.get("cat", id)).json()).status).toBe("draft");

    slow = false;
    const again = await events(await api.reading("cat", id));
    expect(checkEventSequence(again)).toEqual([]);
    expect((await (await api.get("cat", id)).json()).status).toBe("ready");
  });

  it("陈旧的锁（进程崩溃、连接悬挂）超时后可以重新生成", async () => {
    let calls = 0;
    const inner = createMockReadingWriter();
    installRuntime({
      generationLockMs: 30,
      writer: {
        async *write(ctx) {
          calls++;
          if (calls === 1) await new Promise(() => {}); // 永远挂着
          yield* inner.write(ctx);
        },
      },
    });
    const { id } = await createOk("cat", catInput());
    const first = await api.reading("cat", id);
    void first.body!.getReader().read(); // 开始读，写作器挂住
    await new Promise((r) => setTimeout(r, 10));
    expect((await api.reading("cat", id)).status).toBe(409); // 锁还新鲜
    await new Promise((r) => setTimeout(r, 40));
    const second = await events(await api.reading("cat", id));
    expect(checkEventSequence(second)).toEqual([]);
    expect(calls).toBe(2);
  });
});
