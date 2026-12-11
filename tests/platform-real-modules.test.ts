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
import { createScriptedModel } from "@/lib/platform/model/scripted";
import { getRuntime } from "@/lib/platform/runtime";
import { api, catInput, createOk, events, fakeJpeg, installRuntime, realJpeg, resetRuntime } from "./helpers/api";
import { goodReply, sectionOf } from "./reading/writer-helpers";

afterEach(() => resetRuntime());

/** 看图质检的合格回答：与 lib/vision 的提示约定一致（取值见 lib/vision/inspect.ts）。 */
const INSPECT_OK = { 主体: "猫", 只数: "1", 脸部: "正脸", 占画面: "大", 清晰: "清楚", 有人脸: false, 不宜内容: false };

/** 看图抽取的回答：只答两个特征，其余不答（视为看不清）。 */
const EXTRACT_PARTIAL = { 毛色: "纯黑", 眼色: "金", 拿不准: [] };

const LIVE_ENV = { MODEL_MODE: "live", LLM_BASE_URL: "http://127.0.0.1:9", LLM_API_KEY: ["sk", "unit-test"].join("-"), LLM_MODEL: "m" };

/**
 * T1-5：live 与 replay 模式装配真实的看图、古籍匹配、写作模块；这里用脚本化假模型（不联网）把整条链路跑通，
 * 守住「模式选对模块」「真实模块之间的接口对得上」两件事。
 */
describe("真实模块装配（live，假模型）", () => {
  it("质检通过 → 手选特征 → 真实匹配 → 真实写作器逐节生成，引文逐字取自古籍", async () => {
    const vision = createScriptedModel({
      provider: "scripted",
      model: "vision-1",
      mode: "live",
      handler: (req) => JSON.stringify(req.purpose === "vision.extract" ? EXTRACT_PARTIAL : INSPECT_OK),
    });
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
    // 过质检并抽到两个特征，其余请用户确认
    expect(features.status).toBe("partial");
    expect(features.quality?.reasons).toEqual([]);
    expect(features.model.provider).toBe("scripted");
    expect(features.features.map((f) => `${f.feature}=${f.value}`).sort()).toEqual(["毛色=纯黑", "眼色=金"]);
    expect(vision.calls.map((c) => c.purpose).sort()).toEqual(["vision.extract", "vision.inspect"]);

    const edit = featuresEditResponseSchema.parse(
      await (await api.features("cat", created.id, { features: [{ feature: "眼色", value: "金" }] })).json(),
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
    const vision = createScriptedModel({ provider: "scripted", model: "vision-1", mode: "live", handler: () => JSON.stringify(INSPECT_OK) });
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
