import { describe, expect, it } from "vitest";
import { ModelError, type ReadingEvent } from "../../lib/contracts";
import { createScriptedModel } from "../../lib/platform/model/scripted";
import { createReadingWriter, violationStrings, DEFAULT_WRITER_OPTIONS } from "../../lib/reading";
import { ROOT } from "../lore/helpers";
import {
  SAMPLES,
  collect,
  goodReply,
  grammarProblems,
  makeCtx,
  readingOf,
  readingProblems,
  replying,
  sectionOf,
} from "./writer-helpers";

const writerOf = (model: ReturnType<typeof replying>, options = {}) =>
  createReadingWriter({ model, root: ROOT, options });

const deltasOf = (events: ReadingEvent[]) =>
  events.filter((e): e is Extract<ReadingEvent, { type: "delta" }> => e.type === "delta");

describe("写作器：正常流程", () => {
  it.each(SAMPLES)("%s：事件合文法，解读合契约与引文不变式", async (name) => {
    const ctx = makeCtx(name);
    const model = replying(ctx);
    const events = await collect(writerOf(model), ctx);
    expect(grammarProblems(ctx, events)).toEqual([]);
    const reading = readingOf(events);
    expect(readingProblems(reading)).toEqual([]);
    expect(reading.generatedBy).toBe("llm");
    expect(reading.degradedReason).toBeNull();
    expect(reading.critic).toEqual({ passed: true, retried: false, violations: [] });
    expect(reading.model).toEqual({ provider: "scripted", name: "scripted-1", promptVersion: "cat-reading-v2" });
    expect(events.some((e) => e.type === "degraded" || e.type === "reset")).toBe(false);
  });

  it("按计划的节发请求：四节同时发出，用途、字数预算、推理开关、取消信号都带上", async () => {
    const ctx = makeCtx("exact");
    const model = replying(ctx);
    await collect(writerOf(model), ctx);
    expect(model.calls.map(sectionOf).sort()).toEqual(["face", "month", "overview", "year"]);
    for (const req of model.calls) {
      expect(req.messages.map((m) => m.role)).toEqual(["system", "user"]);
      expect(req.maxOutputTokens).toBeGreaterThan(100);
      expect(req.reasoning).toBe("none");
      expect(req.signal).toBeDefined();
      expect(req.timeoutMs).toBe(DEFAULT_WRITER_OPTIONS.callTimeoutMs);
      expect(JSON.stringify(req.messages)).not.toMatch(/\{\{/);
    }
  });

  it("没有识别到特征时只写三节，不调面相", async () => {
    const ctx = makeCtx("exact", { features: null, lore: { schemaVersion: 1, species: "cat", hits: [] } });
    const model = replying(ctx);
    const events = await collect(writerOf(model), ctx);
    expect(model.calls.map(sectionOf).sort()).toEqual(["month", "overview", "year"]);
    expect(readingOf(events).sections.map((s) => s.key)).toEqual(["overview", "year", "month"]);
    expect(grammarProblems(ctx, events)).toEqual([]);
  });

  it("引文由代码按占位符替换，原文逐字取自古籍条文", async () => {
    const ctx = makeCtx("exact");
    const events = await collect(writerOf(replying(ctx)), ctx);
    const reading = readingOf(events);
    const hitQuotes = new Map(ctx.lore.hits.map((h) => [h.entryId, h.quote]));
    expect(reading.citations.length).toBeGreaterThan(0);
    for (const c of reading.citations) expect(c.quote).toBe(hitQuotes.get(c.id));
    const face = reading.sections.find((s) => s.key === "face");
    const classic = face?.blocks.filter((b) => b.basis === "classic") ?? [];
    expect(classic.length).toBe(reading.citations.length);
    for (const b of classic) expect(b.text).toContain(`「${hitQuotes.get(b.citeIds[0])}」`);
    // marker 取自命中里的引书标记
    for (const c of reading.citations) {
      expect(c.marker ?? null).toBe(ctx.lore.hits.find((h) => h.entryId === c.id)?.citation.marker ?? null);
    }
  });

  it("第一节边写边送：分成多块，拼起来就是总评的正文", async () => {
    const ctx = makeCtx("exact");
    const events = await collect(writerOf(replying(ctx, undefined, 5)), ctx);
    const overview = deltasOf(events).filter((d) => d.data.sectionKey === "overview");
    expect(overview.length).toBeGreaterThan(2);
    const reading = readingOf(events);
    const finalText = reading.sections[0].blocks.map((b) => b.text).join("\n\n");
    expect(overview.map((d) => d.data.text).join("").trim()).toBe(finalText);
  });

  it("各节按顺序送出，即使后面的节先写完", async () => {
    const ctx = makeCtx("exact");
    // 总评最慢、本月最快：请求同时发出，但送出的顺序仍是总评、面相、今年、本月
    const delay: Record<string, number> = { overview: 60, face: 40, year: 20, month: 0 };
    const model = createScriptedModel({
      provider: "scripted",
      model: "scripted-1",
      handler: async (req) => {
        const key = sectionOf(req);
        await new Promise((r) => setTimeout(r, delay[key]));
        return goodReply(key, ctx);
      },
    });
    const events = await collect(writerOf(model, { liveFront: false }), ctx);
    const order = deltasOf(events).map((d) => d.data.sectionKey);
    const dedup = order.filter((k, i) => k !== order[i - 1]);
    expect(dedup).toEqual(["overview", "face", "year", "month"]);
    expect(grammarProblems(ctx, events)).toEqual([]);
  });

  it("各节并发：四个请求都发出之后才有任何一个返回", async () => {
    const ctx = makeCtx("exact");
    let started = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const model = createScriptedModel({
      provider: "scripted",
      model: "scripted-1",
      handler: async (req) => {
        started += 1;
        if (started === 4) release();
        await gate; // 四个请求都到了才放行；若是串行，这里永远等不到
        return goodReply(sectionOf(req), ctx);
      },
    });
    const events = await collect(writerOf(model), ctx);
    expect(started).toBe(4);
    expect(readingOf(events).generatedBy).toBe("llm");
  });
});

describe("写作器：重试", () => {
  it("非第一节校验不过：带着问题重试一次，通过后照常出结果，critic 记下重试", async () => {
    const ctx = makeCtx("exact");
    const model = replying(ctx, (key, nth) => (key === "year" && nth === 0 ? "今年须防猫瘟，一定会生病，要多留心。".repeat(3) : undefined));
    const events = await collect(writerOf(model), ctx);
    const reading = readingOf(events);
    expect(reading.generatedBy).toBe("llm");
    expect(reading.critic.retried).toBe(true);
    expect(reading.critic.passed).toBe(true);
    expect(reading.critic.violations.some((v) => v.startsWith("redline："))).toBe(true);
    const yearCalls = model.calls.filter((c) => sectionOf(c) === "year");
    expect(yearCalls).toHaveLength(2);
    // 第二次请求带上了上一稿的问题，温度更低
    const second = yearCalls[1];
    expect(String(second.messages.at(-1)?.content)).toContain("上一稿的问题");
    expect(second.temperature).toBeLessThan(yearCalls[0].temperature as number);
    expect(grammarProblems(ctx, events)).toEqual([]);
    // 重试前这一节没有送出过任何文字，所以不需要 reset
    expect(events.some((e) => e.type === "reset")).toBe(false);
  });

  it("第一节写到一半被校验推翻：已送出的文字不含违规词；发 reset 再重试", async () => {
    const ctx = makeCtx("exact");
    const bad = `雪团日主甲木，性情温和而安静，待人有分寸，不急不躁，平日爱晒太阳，也爱守着窗边。须防猫瘟与病症，一定要小心。${"。".repeat(0)}`;
    const model = replying(ctx, (key, nth) => (key === "overview" && nth === 0 ? bad : undefined), 6);
    const events = await collect(writerOf(model), ctx);
    const types = events.map((e) => e.type);
    expect(types).toContain("reset");
    const resetAt = types.indexOf("reset");
    const before = events.slice(0, resetAt).filter((e) => e.type === "delta") as ReadingEvent[];
    expect(before.length).toBeGreaterThan(0);
    for (const d of deltasOf(events.slice(0, resetAt))) expect(d.data.text).not.toMatch(/猫瘟|病症|一定/);
    const reset = events[resetAt];
    expect(reset.type === "reset" && reset.data.reason).toBe("critic_retry");
    expect(readingOf(events).generatedBy).toBe("llm");
    expect(readingOf(events).critic.retried).toBe(true);
    expect(grammarProblems(ctx, events)).toEqual([]);
  });

  it("第一节里写了占位符：任何一块送出的文字都不含半个占位符，无论分块在哪里切", async () => {
    const ctx = makeCtx("exact");
    const id = ctx.lore.hits[0]?.entryId ?? "maoyuan-001";
    const bad = `雪团日主甲木，性情温和而安静，待人有分寸，不急不躁，平日爱晒太阳，也爱守着窗边。古书说〔引:${id}〕可作参照，不必拘泥，顺其自然便好。`;
    for (const chunk of [1, 2, 3, 5, 7, 11]) {
      const model = replying(ctx, (key, nth) => (key === "overview" && nth === 0 ? bad : undefined), chunk);
      const events = await collect(writerOf(model), ctx);
      const sent = events.filter((e) => e.type === "delta" || e.type === "reset");
      for (const e of sent) if (e.type === "delta") expect(e.data.text, `分块 ${chunk}`).not.toMatch(/[〔〕]|引[:：]/);
      expect(readingOf(events).generatedBy).toBe("llm");
      expect(readingOf(events).critic.retried).toBe(true);
      expect(grammarProblems(ctx, events)).toEqual([]);
    }
  });

  it("模型报错：重试一次成功", async () => {
    const ctx = makeCtx("exact");
    const model = replying(ctx, (key, nth) =>
      key === "month" && nth === 0 ? new ModelError("http_error", "模型服务返回 HTTP 503", 503) : undefined,
    );
    const events = await collect(writerOf(model), ctx);
    expect(readingOf(events).generatedBy).toBe("llm");
    expect(readingOf(events).critic.retried).toBe(true);
    expect(model.calls.filter((c) => sectionOf(c) === "month")).toHaveLength(2);
  });

  it("输出被截断（finishReason 为 length）算失败，重试", async () => {
    const ctx = makeCtx("exact");
    const model = replying(ctx, (key, nth) =>
      key === "year" && nth === 0
        ? { text: "今岁流年丙午，对日主为偏印，偏爱清静，宜留一方静处，莫强求其时时陪伴", finishReason: "length" }
        : undefined,
    );
    const events = await collect(writerOf(model), ctx);
    expect(readingOf(events).generatedBy).toBe("llm");
    expect(readingOf(events).critic.retried).toBe(true);
  });

  it("第一节首次调用就失败：什么都没送出，不发 reset", async () => {
    const ctx = makeCtx("exact");
    const model = replying(ctx, (key, nth) => (key === "overview" && nth === 0 ? new ModelError("stream_interrupted", "流中断") : undefined));
    const events = await collect(writerOf(model), ctx);
    expect(readingOf(events).generatedBy).toBe("llm");
    expect(readingOf(events).critic.retried).toBe(true);
    expect(events.some((e) => e.type === "reset")).toBe(false);
  });

  it("第一节送出一部分后流断了：reset 的原因是 model_retry，之后重写", async () => {
    const ctx = makeCtx("exact");
    const inner = replying(ctx);
    const good = goodReply("overview", ctx);
    let streams = 0;
    const model = {
      info: inner.info,
      complete: (req: Parameters<typeof inner.complete>[0]) => inner.complete(req),
      async *stream(req: Parameters<typeof inner.stream>[0]) {
        if (sectionOf(req) === "overview" && streams++ === 0) {
          const chars = [...good];
          for (let i = 0; i < 60; i += 6) yield { type: "delta" as const, text: chars.slice(i, i + 6).join("") };
          throw new ModelError("stream_interrupted", "流中途断开");
        }
        yield* inner.stream(req);
      },
    };
    const events = await collect(writerOf(model as never), ctx);
    const types = events.map((e) => e.type);
    const at = types.indexOf("reset");
    expect(at).toBeGreaterThan(0);
    expect(types.slice(0, at).every((t) => t === "delta")).toBe(true);
    const reset = events[at];
    expect(reset.type === "reset" && reset.data.reason).toBe("model_retry");
    expect(readingOf(events).generatedBy).toBe("llm");
    expect(grammarProblems(ctx, events)).toEqual([]);
  });
});

describe("写作器：降级到规则版", () => {
  const degradeCases: [string, (key: string, nth: number) => never | string | ModelError | undefined, string][] = [
    ["两次都违反红线", (key) => (key === "year" ? "今年一定会遇到灾祸，须防猫瘟。".repeat(4) : undefined), "critic"],
    ["两次都超时", (key) => (key === "month" ? new ModelError("timeout", "超时") : undefined), "timeout"],
    ["两次都 HTTP 错误", (key) => (key === "face" ? new ModelError("http_error", "HTTP 500", 500) : undefined), "model_error"],
    ["空内容（推理吃光预算）", (key) => (key === "overview" ? new ModelError("empty_content", "空") : undefined), "model_error"],
  ];

  it.each(degradeCases)("%s", async (_name, make, reason) => {
    const ctx = makeCtx("exact");
    const model = replying(ctx, (key, nth) => make(key, nth) as never);
    const events = await collect(writerOf(model), ctx);
    expect(grammarProblems(ctx, events)).toEqual([]);
    const degraded = events.find((e) => e.type === "degraded");
    expect(degraded && degraded.type === "degraded" && degraded.data).toEqual({ reason, fallback: "rules" });
    const reading = readingOf(events);
    expect(reading.generatedBy).toBe("rules");
    expect(reading.degradedReason).toBe(reason);
    expect(readingProblems(reading)).toEqual([]);
    expect(reading.model).toEqual({ provider: "rules", name: "rules", promptVersion: "rules-v1" });
    if (reason === "critic") {
      expect(reading.critic.passed).toBe(false);
      expect(reading.critic.violations.length).toBeGreaterThan(0);
    } else {
      expect(reading.critic.passed).toBe(true);
    }
  });

  it("配置类错误不重试", async () => {
    const ctx = makeCtx("exact");
    const model = replying(ctx, () => new ModelError("config", "缺少 LLM_API_KEY"));
    const events = await collect(writerOf(model), ctx);
    expect(readingOf(events).degradedReason).toBe("model_error");
    expect(model.calls.length).toBeLessThanOrEqual(4); // 每节只调一次
  });

  it("第一节已经送出文字后降级：degraded 之后不再有 delta", async () => {
    const ctx = makeCtx("exact");
    const model = replying(ctx, (key) => (key === "year" ? new ModelError("http_error", "HTTP 500", 500) : undefined), 5);
    const events = await collect(writerOf(model), ctx);
    const types = events.map((e) => e.type);
    expect(types.at(-2)).toBe("degraded");
    expect(types.at(-1)).toBe("reading");
    expect(grammarProblems(ctx, events)).toEqual([]);
  });

  it("当天预算已用尽（rulesOnly）：不调模型，直接规则版", async () => {
    const ctx = makeCtx("exact", { rulesOnly: "budget" });
    const model = replying(ctx);
    const events = await collect(writerOf(model), ctx);
    expect(model.calls).toHaveLength(0);
    expect(events.map((e) => e.type)).toEqual(["degraded", "reading"]);
    const reading = readingOf(events);
    expect(reading.degradedReason).toBe("budget");
    expect(grammarProblems(ctx, events)).toEqual([]);
    expect(readingProblems(reading)).toEqual([]);
  });

  it("整篇调用次数超过上限：降级，原因 budget", async () => {
    const ctx = makeCtx("exact");
    const model = replying(ctx);
    const events = await collect(writerOf(model, { maxModelCalls: 2 }), ctx);
    expect(readingOf(events).degradedReason).toBe("budget");
    expect(model.calls.length).toBeLessThanOrEqual(2);
  });

  it("总时限到了：降级，原因 timeout", async () => {
    const ctx = makeCtx("exact");
    const model = createScriptedModel({
      provider: "scripted",
      model: "scripted-1",
      handler: async () => {
        await new Promise((r) => setTimeout(r, 300));
        return "不会用到";
      },
    });
    const t0 = Date.now();
    const events = await collect(writerOf(model as never, { totalTimeoutMs: 40 }), ctx);
    expect(Date.now() - t0).toBeLessThan(250);
    expect(readingOf(events).degradedReason).toBe("timeout");
    expect(grammarProblems(ctx, events)).toEqual([]);
  });

  it("调用方取消：不再等模型，直接给规则版收尾", async () => {
    const ac = new AbortController();
    const ctx = makeCtx("exact", { signal: ac.signal });
    const model = createScriptedModel({
      provider: "scripted",
      model: "scripted-1",
      handler: async () => {
        await new Promise((r) => setTimeout(r, 300));
        return "不会用到";
      },
    });
    setTimeout(() => ac.abort(), 30);
    const t0 = Date.now();
    const events = await collect(writerOf(model as never), ctx);
    expect(Date.now() - t0).toBeLessThan(250);
    expect(readingOf(events).generatedBy).toBe("rules");
  });

  it("物种数据不全：不调模型，给最简的规则版，不抛异常", async () => {
    const base = makeCtx("exact");
    const ctx = { ...base, species: "zz-empty", lore: { ...base.lore, species: "zz-empty" } };
    const model = replying(base);
    const events = await collect(writerOf(model), ctx);
    expect(model.calls).toHaveLength(0);
    const reading = readingOf(events);
    expect(reading.degradedReason).toBe("model_error");
    expect(reading.sections).toHaveLength(1);
    expect(readingProblems(reading)).toEqual([]);
    expect(grammarProblems(ctx, events)).toEqual([]);
  });

  it("规则版：同一输入结果相同，校验器认可其中的推演文字", async () => {
    const ctx = makeCtx("exact", { rulesOnly: "budget" });
    const a = readingOf(await collect(writerOf(replying(ctx)), ctx));
    const b = readingOf(await collect(writerOf(replying(ctx)), ctx));
    expect(a).toEqual(b);
    expect(violationStrings({ passed: true, violations: [] })).toEqual([]);
  });
});
