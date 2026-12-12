import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { featuresSchema, fixedClock, ModelError } from "@/lib/contracts";
import { createScriptedModel } from "@/lib/platform/model";
import { getSpeciesPack, resetSpeciesRegistry } from "@/lib/species";
import {
  buildExtractPrompt,
  buildExtractRequest,
  createVisionAdapter,
  extractFeatures,
  interpretExtraction,
  loadVisionFile,
} from "@/lib/vision";
import { extractJsonSchema, RECOGNIZED_MIN_CONFIDENCE, SIDE_FACE_FACTOR } from "@/lib/vision/extract";
import { catSpec, extractAnswer, photo, route } from "./vision-helpers";

const clock = fixedClock("2026-12-10T00:00:00+08:00");
const GOOD_INSPECT = JSON.stringify({ 主体: "猫", 只数: "1", 脸部: "正脸", 占画面: "大", 清晰: "清楚", 有人脸: false, 不宜内容: false });
const DATA_URL = "data:image/png;base64,AAAA";

describe("抽取：枚举与提示词由词表生成", () => {
  const spec = catSpec();
  const cat = getSpeciesPack("cat");

  it("提示词里每个可抽取取值都带白话描述（来自 features.json 的 gloss）", () => {
    const { system } = buildExtractPrompt(cat, spec);
    let atoms = 0;
    for (const f of spec.fields) {
      for (const a of f.atoms) {
        atoms++;
        expect(a.gloss, `${f.feature}/${a.id} 缺描述`).not.toBe("");
        expect(system).toContain(`「${a.id}」${a.gloss}`);
      }
    }
    expect(atoms).toBeGreaterThanOrEqual(30);
  });

  it("每个可抽取特征都有 vision.json 里的一句提示；提示与脸部特征的名字都是词表里的特征", () => {
    const config = loadVisionFile(cat)!.extract!;
    for (const f of spec.fields) expect(config.featureHints[f.feature], `${f.feature} 缺提示`).toBeTruthy();
    // 词表可以把某个特征改成不再由照片抽取（extract=false），vision.json 里留着它的旧条目是无害的，所以只要求名字在词表里，不要求仍可抽取，
    // 这样词表（T5）与 vision.json（T4）的改动不必同一个提交。
    const inVocab = (name: string) => spec.vocab.normalize(name, "其他") !== null;
    for (const name of config.faceFeatures) expect(inVocab(name), `${name} 不在词表`).toBe(true);
    for (const name of Object.keys(config.featureHints)) expect(inVocab(name), `${name} 不在词表`).toBe(true);
  });

  it("不可抽取的取值不进枚举", () => {
    const schema = extractJsonSchema(spec) as { properties: Record<string, { enum?: string[]; items?: { enum: string[] } }> };
    const colour = schema.properties["毛色"].enum!;
    expect(colour).toContain("纯黄");
    expect(colour).not.toContain("褐花"); // extract=false
    expect(colour).toContain("其他");
    expect(colour).toContain("看不清");
    const stripe = schema.properties["斑纹"].items!.enum; // many：数组
    expect(stripe).toContain("虎纹");
    expect(stripe).not.toContain("无"); // 斑纹的「无」extract=false
  });

  it("json_schema 的 required 与特征清单一致，请求用途为 vision.extract", () => {
    const req = buildExtractRequest(cat, spec, DATA_URL, "schema");
    expect(req.purpose).toBe("vision.extract");
    expect(req.json).toMatchObject({ mode: "schema" });
    expect((extractJsonSchema(spec) as { required: string[] }).required).toEqual([...spec.fields.map((f) => f.feature), "拿不准"]);
    expect(buildExtractRequest(cat, spec, DATA_URL, "object").json).toEqual({ mode: "object" });
  });
});

describe("抽取：解释模型回答（代码规则）", () => {
  const spec = catSpec();
  const frontal = { frontal: true };

  it("全部识别且没有拿不准的：status ok，置信度 0.9，来源 model", () => {
    const r = interpretExtraction(extractAnswer(spec), spec, frontal)!;
    expect(r.status).toBe("ok");
    expect(r.items.every((i) => i.confidence === 0.9 && i.source === "model")).toBe(true);
    expect(r.unseen).toEqual([]);
    expect(r.dropped).toEqual([]);
  });

  it("输出 100% 属于词表：越界值丢弃，别名归一，没列出的取值丢弃", () => {
    const r = interpretExtraction(
      extractAnswer(spec, {
        毛色: "橘猫", // 别名 → 纯黄
        眼色: "蓝色", // 不在词表
        斑纹: "无", // 在词表但 extract=false，没列给模型
        尾: "其他", // residual
      }),
      spec,
      frontal,
    )!;
    const get = (feature: string) => r.items.filter((i) => i.feature === feature).map((i) => i.value);
    expect(get("毛色")).toEqual(["纯黄"]);
    expect(get("眼色")).toEqual([]);
    expect(get("斑纹")).toEqual([]);
    expect(get("尾")).toEqual(["其他"]);
    expect(r.dropped).toHaveLength(2);
    expect(r.dropped).toEqual(
      expect.arrayContaining([
        { feature: "眼色", value: "蓝色", reason: "out_of_vocab" },
        { feature: "斑纹", value: "无", reason: "not_offered" },
      ]),
    );
    expect(r.unseen).toEqual(expect.arrayContaining(["眼色", "斑纹"]));
    // 被丢弃或没识别的「必看」特征让 status 退到 partial
    expect(r.status).toBe("partial");
  });

  it("看不清、缺失的特征不产出，进 unseen", () => {
    const r = interpretExtraction(extractAnswer(spec, { 眼色: "看不清", 尾: undefined }), spec, frontal)!;
    expect(r.items.some((i) => i.feature === "眼色" || i.feature === "尾")).toBe(false);
    expect(r.unseen).toEqual(expect.arrayContaining(["眼色", "尾"]));
    expect(r.status).toBe("partial");
  });

  it("多选特征可以有多个值；一选一给了多个只留第一个", () => {
    const r = interpretExtraction(extractAnswer(spec, { 斑纹: ["虎纹", "身足尾俱花", "虎纹"], 毛色: ["纯黑", "纯白"] }), spec, frontal)!;
    expect(r.items.filter((i) => i.feature === "斑纹").map((i) => i.value)).toEqual(["虎纹", "身足尾俱花"]);
    expect(r.items.filter((i) => i.feature === "毛色").map((i) => i.value)).toEqual(["纯黑"]);
    expect(r.dropped).toContainEqual({ feature: "毛色", value: "纯白", reason: "extra_value" });
  });

  it("列在「拿不准」里的值照样返回、置信度 0.4，但不算已识别，status 退到 partial", () => {
    const r = interpretExtraction(extractAnswer(spec, { 毛色: "纯黑" }, ["毛色"]), spec, frontal)!;
    expect(r.items.find((i) => i.feature === "毛色")).toMatchObject({ value: "纯黑", confidence: 0.4 });
    expect(r.items.find((i) => i.feature === "耳")).toMatchObject({ confidence: 0.9 });
    expect(r.status).toBe("partial");
  });

  it("非正脸：脸部特征置信度打折，其他特征不变；拿不准的脸部特征掉到更低", () => {
    const answer = extractAnswer(spec, { 眼色: "金", 耳: "大" }, ["眼色"]);
    const side = interpretExtraction(answer, spec, { frontal: false })!;
    const conf = (feature: string) => side.items.find((i) => i.feature === feature)!.confidence;
    expect(conf("耳")).toBe(Math.round(0.9 * SIDE_FACE_FACTOR * 100) / 100);
    expect(conf("眼色")).toBe(Math.round(0.4 * SIDE_FACE_FACTOR * 100) / 100);
    expect(conf("眼色")).toBeLessThan(RECOGNIZED_MIN_CONFIDENCE);
    expect(conf("耳")).toBeGreaterThanOrEqual(RECOGNIZED_MIN_CONFIDENCE);
    expect(conf("毛色")).toBe(0.9);
    expect(side.status).toBe("partial");
  });

  it("「拿不准」里写了不认识的名字、值写成数字或空串：忽略，不影响其他特征", () => {
    const answer = { ...extractAnswer(spec), 拿不准: ["不存在", 3], 毛色: 5, 眼色: "" };
    const r = interpretExtraction(answer, spec, frontal)!;
    expect(r.items.some((i) => i.feature === "毛色" || i.feature === "眼色")).toBe(false);
    expect(r.items.length).toBeGreaterThan(5);
  });

  it("不是对象的回答返回 null", () => {
    expect(interpretExtraction("纯黑", spec, frontal)).toBeNull();
    expect(interpretExtraction([1, 2], spec, frontal)).toBeNull();
    expect(interpretExtraction(null, spec, frontal)).toBeNull();
  });

  it("一个有效值都没有：status manual", () => {
    expect(interpretExtraction({}, spec, frontal)).toMatchObject({ status: "manual", items: [] });
  });
});

describe("抽取：重试与降级", () => {
  const cat = getSpeciesPack("cat");
  const spec = catSpec();
  const make = (handler: Parameters<typeof createScriptedModel>[0]["handler"]) => createScriptedModel({ handler });

  it("第一次回答不是合法格式，重试一次后成功", async () => {
    let n = 0;
    const model = make(() => (n++ === 0 ? JSON.stringify([1, 2]) : JSON.stringify(extractAnswer(spec))));
    const r = await extractFeatures({ model, jsonMode: "schema" }, cat, spec, DATA_URL, { frontal: true });
    expect(r).toMatchObject({ ok: true, attempts: 2 });
  });

  it("两次都没有有效取值：ok=false", async () => {
    const model = make(() => JSON.stringify(extractAnswer(spec, Object.fromEntries(spec.fields.map((f) => [f.feature, f.many ? ["不存在"] : "不存在"])))));
    const r = await extractFeatures({ model, jsonMode: "schema" }, cat, spec, DATA_URL, { frontal: true });
    expect(r).toMatchObject({ ok: false, failure: "no_valid_value", attempts: 2 });
    expect(model.calls).toHaveLength(2);
  });

  it("配置错误、模型不存在不重试", async () => {
    const model = make(() => new ModelError("config", "没配置"));
    const r = await extractFeatures({ model, jsonMode: "schema" }, cat, spec, DATA_URL, { frontal: true });
    expect(r).toMatchObject({ ok: false, failure: "config", attempts: 1 });
  });

  it("调用方取消：抛 AbortError，不当失败", async () => {
    const ac = new AbortController();
    ac.abort();
    const model = make(() => JSON.stringify(extractAnswer(spec)));
    await expect(extractFeatures({ model, jsonMode: "schema", signal: ac.signal }, cat, spec, DATA_URL, { frontal: true })).rejects.toMatchObject({
      name: "AbortError",
    });
  });

  it("提示词模式下带围栏的回答也能解析", async () => {
    const model = make(() => "```json\n" + JSON.stringify(extractAnswer(spec)) + "\n```");
    const r = await extractFeatures({ model, jsonMode: "prompt" }, cat, spec, DATA_URL, { frontal: true });
    expect(r.ok).toBe(true);
  });
});

describe("createVisionAdapter：质检加抽取", () => {
  const spec = catSpec();
  const make = (handler: Parameters<typeof createScriptedModel>[0]["handler"]) => {
    const model = createScriptedModel({ handler, provider: "relay", model: "m1" });
    return { model, adapter: createVisionAdapter({ model, clock, jsonMode: "schema" }) };
  };

  it("通过质检后抽取，返回的 FeaturesJSON 通过契约校验，特征全在词表里", async () => {
    const { adapter } = make(route(GOOD_INSPECT, extractAnswer(spec, { 眼色: "金" })));
    const f = await adapter.analyze("cat", photo);
    expect(featuresSchema.safeParse(f).success).toBe(true);
    expect(f.status).toBe("ok");
    expect(f.features.find((i) => i.feature === "眼色")).toEqual({ feature: "眼色", value: "金", confidence: 0.9, source: "model" });
    const vocab = spec.vocab;
    for (const item of f.features) expect(vocab.normalize(item.feature, item.value)).toBe(item.value);
  });

  it("侧脸通过质检，抽取时脸部特征置信度打折", async () => {
    const side = JSON.stringify({ ...JSON.parse(GOOD_INSPECT), 脸部: "侧脸" });
    const { adapter } = make(route(side, extractAnswer(spec)));
    const f = await adapter.analyze("cat", photo);
    expect(f.quality?.frontal).toBe(false);
    expect(f.features.find((i) => i.feature === "耳")!.confidence).toBe(0.63);
    expect(f.features.find((i) => i.feature === "毛色")!.confidence).toBe(0.9);
  });

  it("抽取失败：照片不被拒，status manual 且保留质检结果", async () => {
    const { adapter, model } = make(route(GOOD_INSPECT, "不是 JSON"));
    const f = await adapter.analyze("cat", photo);
    expect(featuresSchema.safeParse(f).success).toBe(true);
    expect(f).toMatchObject({ status: "manual", features: [] });
    expect(f.quality).toMatchObject({ isTarget: true, safe: true, reasons: [] });
    expect(model.calls.filter((c) => c.purpose === "vision.extract")).toHaveLength(2);
  });

  it("抽取超时：同样降级为 manual，不影响质检结论", async () => {
    const { adapter } = make(route(GOOD_INSPECT, new ModelError("timeout", "超时")));
    const f = await adapter.analyze("cat", photo);
    expect(f.status).toBe("manual");
    expect(f.quality?.reasons).toEqual([]);
  });

  it("默认并行：质检拒绝时在途的抽取请求被取消（信号已 abort）", async () => {
    let extractSignal: AbortSignal | undefined;
    const { adapter } = make((req) => {
      if (req.purpose === "vision.extract") {
        extractSignal = req.signal;
        return JSON.stringify(extractAnswer(spec));
      }
      return JSON.stringify({ ...JSON.parse(GOOD_INSPECT), 清晰: "很糊" });
    });
    const f = await adapter.analyze("cat", photo);
    expect(f.status).toBe("rejected");
    expect(f.features).toEqual([]);
    expect(extractSignal?.aborted).toBe(true);
  });

  it("sequential：质检拒绝时根本不发抽取请求；通过时先质检后抽取", async () => {
    const model = createScriptedModel({ handler: route(JSON.stringify({ ...JSON.parse(GOOD_INSPECT), 只数: "2只及以上" }), extractAnswer(spec)) });
    const adapter = createVisionAdapter({ model, clock, jsonMode: "schema", sequential: true });
    expect((await adapter.analyze("cat", photo)).status).toBe("rejected");
    expect(model.calls.map((c) => c.purpose)).toEqual(["vision.inspect"]);

    const model2 = createScriptedModel({ handler: route(GOOD_INSPECT, extractAnswer(spec)) });
    const f = await createVisionAdapter({ model: model2, clock, jsonMode: "schema", sequential: true }).analyze("cat", photo);
    expect(f.status).toBe("ok");
    expect(model2.calls.map((c) => c.purpose)).toEqual(["vision.inspect", "vision.extract"]);
  });

  it("调用方取消：抛 AbortError，并取消在途的抽取", async () => {
    const ac = new AbortController();
    let extractSignal: AbortSignal | undefined;
    const model = createScriptedModel({
      handler: async (req) => {
        if (req.purpose === "vision.extract") extractSignal = req.signal;
        ac.abort();
        return req.purpose === "vision.extract" ? JSON.stringify(extractAnswer(spec)) : GOOD_INSPECT;
      },
    });
    const adapter = createVisionAdapter({ model, clock });
    await expect(adapter.analyze("cat", photo, { signal: ac.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(extractSignal?.aborted).toBe(true);
  });

  it("部分识别：status partial", async () => {
    const { adapter } = make(route(GOOD_INSPECT, extractAnswer(spec, { 尾: "看不清" })));
    const f = await adapter.analyze("cat", photo);
    expect(f.status).toBe("partial");
    expect(f.features.some((i) => i.feature === "尾")).toBe(false);
  });
});

describe("加新物种只补数据：另一个物种的词表与提示词", () => {
  let dir = "";
  const prevDir = process.env.SPECIES_DIR;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "species-"));
    const mk = (id: string, name: string, extract: boolean) => {
      mkdirSync(path.join(dir, id), { recursive: true });
      const w = (f: string, v: unknown) => writeFileSync(path.join(dir, id, f), JSON.stringify(v));
      w("pack.json", {
        schemaVersion: 1,
        id,
        enabled: true,
        name,
        petTerm: name,
        lifespan: { minYears: 10, maxYears: 15 },
        lifeStages: [{ key: "a", label: "幼年", fromMonths: 0 }],
      });
      w("vision.json", {
        schemaVersion: 1,
        promptVersion: `v-${id}`,
        inspect: { subjectHint: "" },
        ...(extract ? { extract: { featureHints: { 耳型: "看耳朵立着还是垂着" }, faceFeatures: ["耳型"] } } : {}),
      });
      w("features.json", {
        schemaVersion: 1,
        residual: "其他",
        features: [
          {
            id: "耳型",
            photo_observable: "是",
            cardinality: "one",
            atoms: [
              { id: "立", aliases: ["竖耳"], extract: true, gloss: "耳朵直立" },
              { id: "垂", aliases: [], extract: true, gloss: "耳朵下垂" },
              { id: "半立", aliases: [], extract: false },
            ],
          },
        ],
      });
    };
    mk("cat", "猫", true);
    mk("dog", "犬", true);
    process.env.SPECIES_DIR = dir;
    resetSpeciesRegistry();
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    if (prevDir === undefined) delete process.env.SPECIES_DIR;
    else process.env.SPECIES_DIR = prevDir;
    resetSpeciesRegistry();
  });

  it("同一套代码按另一个物种的词表出提示词、校验回答", async () => {
    const model = createScriptedModel({
      handler: route(JSON.stringify({ 主体: "犬", 只数: "1", 脸部: "正脸", 占画面: "大", 清晰: "清楚", 有人脸: false, 不宜内容: false }), {
        耳型: "竖耳",
        拿不准: [],
      }),
    });
    const adapter = createVisionAdapter({ model, clock });
    const f = await adapter.analyze("dog", photo);
    expect(f.status).toBe("ok");
    expect(f.features).toEqual([{ feature: "耳型", value: "立", confidence: 0.9, source: "model" }]);
    const extractCall = model.calls.find((c) => c.purpose === "vision.extract")!;
    const system = extractCall.messages[0].content as string;
    expect(system).toContain("犬照片的特征观察员");
    expect(system).toContain("「立」耳朵直立；「垂」耳朵下垂");
    expect(system).not.toContain("半立"); // extract=false
    expect(f.model.promptVersion).toBe("v-dog");
  });
});
