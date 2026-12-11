import { afterEach, describe, expect, it } from "vitest";
import {
  checkEventSequence,
  checkReadingInvariants,
  featuresEditResponseSchema,
  featuresSchema,
  type ReadingContext,
  type StreamEvent,
} from "@/lib/contracts";
import { createChartEngine } from "@/lib/chart";
import { createLoreMatcher } from "@/lib/lore";
import { createScriptedModel } from "@/lib/platform/model/scripted";
import { getRuntime } from "@/lib/platform/runtime";
import { api, catInput, createOk, events, fakeJpeg, installRuntime, realJpeg, resetRuntime } from "./helpers/api";
import { goodReply, sectionOf } from "./reading/writer-helpers";
import { visionHandler } from "./helpers/vision-script";

afterEach(() => resetRuntime());

const LIVE_ENV = { MODEL_MODE: "live", LLM_BASE_URL: "http://127.0.0.1:9", LLM_API_KEY: ["sk", "unit-test"].join("-"), LLM_MODEL: "m" };

/**
 * T1-5：live 与 replay 模式装配真实的看图、古籍匹配、写作模块；这里用脚本化假模型（不联网）把整条链路跑通，
 * 守住「模式选对模块」「真实模块之间的接口对得上」两件事。
 */
describe("真实模块装配（live，假模型）", () => {
  it("质检通过 → 手选特征 → 真实匹配 → 真实写作器逐节生成，引文逐字取自古籍", async () => {
    const vision = createScriptedModel({ provider: "scripted", model: "vision-1", mode: "live", handler: visionHandler() });
    let ctx: ReadingContext | null = null;
    const text = createScriptedModel({
      provider: "scripted",
      model: "text-1",
      mode: "live",
      handler: (req) => goodReply(sectionOf(req), ctx as ReadingContext),
    });
    installRuntime({ env: LIVE_ENV, models: { text, vision } });

    const created = await createOk("cat", catInput());

    const photo = await api.photo("cat", created.id, realJpeg());
    expect(photo.status).toBe(200);
    const features = featuresSchema.parse(await photo.json());
    // 真实看图：先质检，过了再抽特征（两次调用），特征取自物种包的词表
    expect(["ok", "partial"]).toContain(features.status);
    expect(features.quality?.reasons).toEqual([]);
    expect(features.model.provider).toBe("scripted");
    expect(vision.calls.map((c) => c.purpose).sort()).toEqual(["vision.extract", "vision.inspect"]);
    expect(features.features.length).toBeGreaterThan(0);
    const known = createLoreMatcher();
    for (const f of features.features) expect(known.isKnownFeatureValue("cat", f.feature, f.value)).toBe(true);

    // 用户在识别结果上再手选一项（全量替换）；真实古籍匹配得到条文
    const picked = features.features.filter((f) => f.feature !== "眼色").map(({ feature, value }) => ({ feature, value }));
    const edit = featuresEditResponseSchema.parse(
      await (await api.features("cat", created.id, { features: [...picked, { feature: "眼色", value: "金" }] })).json(),
    );
    expect(edit.lore.hits.length).toBeGreaterThan(0); // 真实古籍匹配
    ctx = { species: "cat", input: catInput() as never, chart: created.chart, features: edit.features, lore: edit.lore, clock: getRuntime().clock };

    const evs = await events(await api.reading("cat", created.id));
    expect(checkEventSequence(evs)).toEqual([]);
    expect(evs.some((e) => e.type === "degraded")).toBe(false);
    const reading = (evs.find((e) => e.type === "reading") as Extract<StreamEvent, { type: "reading" }>).data;
    expect(reading.generatedBy).toBe("llm");
    expect(checkReadingInvariants(reading)).toEqual([]);
    expect(reading.citations.length).toBeGreaterThan(0);
    for (const c of reading.citations) expect(edit.lore.hits.find((h) => h.entryId === c.id)?.quote).toBe(c.quote);
    expect(text.calls.every((c) => c.purpose.startsWith("reading."))).toBe(true);
  });

  it("写作模型乱写（引文原文、空话）时，真实写作器把关后降级成规则版，整条流仍合法", async () => {
    const vision = createScriptedModel({ provider: "scripted", model: "vision-1", mode: "live", handler: visionHandler() });
    const text = createScriptedModel({ provider: "scripted", model: "text-1", mode: "live", handler: () => "「随便编的引文」说它必有大福，一定。" });
    installRuntime({ env: LIVE_ENV, models: { text, vision } });

    const created = await createOk("cat", catInput());
    await api.features("cat", created.id, { features: [{ feature: "眼色", value: "金" }] });
    const evs = await events(await api.reading("cat", created.id));
    expect(checkEventSequence(evs)).toEqual([]);
    expect(evs.some((e) => e.type === "degraded")).toBe(true);
    const reading = (evs.find((e) => e.type === "reading") as Extract<StreamEvent, { type: "reading" }>).data;
    expect(reading.generatedBy).toBe("rules");
    expect(checkReadingInvariants(reading)).toEqual([]);
  });

  it("看图模型不可用：照片记为 rejected（check_unavailable），不卡住后面的手选与解读", async () => {
    const vision = createScriptedModel({
      provider: "scripted",
      model: "vision-1",
      mode: "live",
      handler: () => {
        throw new Error("boom");
      },
    });
    const text = createScriptedModel({ provider: "scripted", model: "text-1", mode: "live", handler: () => "无" });
    installRuntime({ env: LIVE_ENV, models: { text, vision } });
    const created = await createOk("cat", catInput());
    const photo = featuresSchema.parse(await (await api.photo("cat", created.id, realJpeg())).json());
    expect(photo.status).toBe("rejected");
    expect(photo.quality?.reasons).toEqual(["check_unavailable"]);
  });
});

describe("模式矩阵", () => {
  it("mock 模式：不碰模型，看图与写作是假实现，古籍匹配与排盘是真实的", async () => {
    installRuntime();
    const created = await createOk("cat", catInput());
    expect(created.chart).toEqual(createChartEngine().computeChart(catInput() as never, getRuntime().clock));
    const photo = featuresSchema.parse(await (await api.photo("cat", created.id, fakeJpeg())).json());
    expect(photo.model.provider).toBe("mock");
    // mock 看图挑的是特征词表里的原子取值，真实古籍匹配认得
    expect(photo.features.length).toBeGreaterThan(0);
  });
});
