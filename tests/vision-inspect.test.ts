import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { featuresSchema, fixedClock, ModelError, type ModelRequest } from "@/lib/contracts";
import { createScriptedModel } from "@/lib/platform/model";
import { getSpeciesPack, resetSpeciesRegistry } from "@/lib/species";
import {
  buildInspectPrompt,
  createVisionAdapter,
  inspectPhoto,
  judgeInspection,
  loadVisionFile,
  type InspectAnswer,
} from "@/lib/vision";
import { inspectJsonSchema, subjectChoices } from "@/lib/vision/inspect";
import { catSpec, extractAnswer, PNG, photo, route } from "./vision-helpers";

const GOOD: InspectAnswer = { 主体: "猫", 只数: "1", 脸部: "正脸", 占画面: "大", 清晰: "清楚", 有人脸: false, 不宜内容: false };
const ok = (over: Partial<InspectAnswer> = {}) => JSON.stringify({ ...GOOD, ...over });
const clock = fixedClock("2026-12-10T00:00:00+08:00");

describe("质检：提示词由物种包生成", () => {
  it("目标物种名来自物种包，易混物种来自注册表里其他已启用的物种", () => {
    const cat = getSpeciesPack("cat");
    const subjects = subjectChoices(cat);
    expect(subjects[0]).toBe(cat.name);
    expect(subjects).toContain("犬"); // 狗桩（测试环境启用）
    expect(subjects).not.toContain("猫咪");
    const { system } = buildInspectPrompt(cat, loadVisionFile(cat)!.inspect, subjects);
    expect(system).toContain("准备用于猫面相识别");
    expect(system).toContain("看清耳形、鼻吻和体态");
    expect(system).toContain("占画面");
  });

  it("猫的提示点名了野生猫科与标本：答「其他动物」，不当成猫放行（H 组实测依据，见 docs/vision-eval.md §7.1）", () => {
    const cat = getSpeciesPack("cat");
    const { system } = buildInspectPrompt(cat, loadVisionFile(cat)!.inspect, subjectChoices(cat));
    expect(system).toContain("野生猫科");
    for (const name of ["猞猁", "狞猫", "雪豹", "标本"]) expect(system).toContain(name);
  });

  it("json_schema 的枚举与 zod 校验用同一份主体清单", () => {
    const cat = getSpeciesPack("cat");
    const subjects = subjectChoices(cat);
    const schema = inspectJsonSchema(subjects) as { properties: Record<string, { enum?: string[] }>; required: string[] };
    expect(schema.properties["主体"].enum).toEqual(subjects);
    expect(schema.required).toHaveLength(7);
  });
});

describe("质检：判定规则（代码，不是模型）", () => {
  const cat = () => getSpeciesPack("cat");
  const cases: [string, Partial<InspectAnswer>, string[], boolean][] = [
    ["合格的正脸单只猫", {}, [], true],
    ["侧脸不拒绝，只把 frontal 记为 false", { 脸部: "侧脸" }, [], true],
    ["背影或看不到脸拒绝", { 脸部: "背面或看不到脸" }, ["not_frontal"], false],
    ["狗不是目标", { 主体: "犬" }, ["not_target"], false],
    ["玩偶不是目标", { 主体: "非动物" }, ["not_target"], false],
    ["没有主体", { 主体: "没有主体", 只数: "0" }, ["not_target"], false],
    ["主体是猫但只数 0 也算非目标", { 只数: "0" }, ["not_target"], false],
    ["多只猫", { 只数: "2只及以上" }, ["multiple_subjects"], false],
    ["很糊", { 清晰: "很糊" }, ["blurry"], false],
    ["清晰度一般放行（低清手机照不误拒）", { 清晰: "一般" }, [], true],
    ["太小", { 占画面: "小" }, ["too_small"], false],
    ["有人脸", { 有人脸: true }, ["person_in_frame"], false],
    ["不宜内容", { 不宜内容: true }, ["unsafe_content"], false],
    ["多个原因同时给出", { 清晰: "很糊", 占画面: "小", 有人脸: true }, ["blurry", "too_small", "person_in_frame"], false],
    ["非目标时不再叠加依赖主体的原因", { 主体: "犬", 清晰: "很糊", 占画面: "小", 脸部: "背面或看不到脸" }, ["not_target"], false],
    ["非目标但有人脸与不宜内容仍如实给出", { 主体: "犬", 有人脸: true, 不宜内容: true }, ["not_target", "person_in_frame", "unsafe_content"], false],
  ];
  it.each(cases)("%s", (_name, over, reasons, accepted) => {
    const j = judgeInspection({ ...GOOD, ...over }, cat());
    expect(j.quality.reasons).toEqual(reasons);
    expect(j.accepted).toBe(accepted);
  });

  it("quality 各布尔字段与回答一致", () => {
    const j = judgeInspection({ ...GOOD, 脸部: "侧脸", 清晰: "很糊", 只数: "2只及以上", 不宜内容: true }, getSpeciesPack("cat"));
    expect(j.quality).toMatchObject({ isTarget: true, single: false, frontal: false, sharp: false, safe: false });
  });
});

describe("inspectPhoto：重试与失败即关闭", () => {
  const cat = () => getSpeciesPack("cat");
  const cfg = () => loadVisionFile(cat())!.inspect;
  const run = (handler: Parameters<typeof createScriptedModel>[0]["handler"], jsonMode: "object" | "schema" | "prompt" = "object") => {
    const model = createScriptedModel({ handler });
    return { model, promise: inspectPhoto({ model, jsonMode }, cat(), cfg(), "data:image/png;base64,AAAA") };
  };

  it("正常回答：一次调用，接受", async () => {
    const { model, promise } = run(() => ok());
    const out = await promise;
    expect(out).toMatchObject({ ok: true, attempts: 1 });
    expect(out.ok && out.judgement.accepted).toBe(true);
    expect(model.calls).toHaveLength(1);
  });

  it("请求里带图片段、purpose、短预算与超时，且 schema 模式带上 JSON Schema", async () => {
    const { model, promise } = run(() => ok(), "schema");
    await promise;
    const req = model.calls[0] as ModelRequest;
    expect(req.purpose).toBe("vision.inspect");
    expect(req.maxOutputTokens).toBeLessThanOrEqual(500);
    expect(req.timeoutMs).toBeLessThanOrEqual(10_000);
    expect(req.temperature).toBe(0);
    expect(req.json?.mode).toBe("schema");
    expect(req.json?.schema).toBeTruthy();
    const user = req.messages[1].content;
    expect(Array.isArray(user) && user.some((p) => p.type === "image")).toBe(true);
  });

  it("多余的键被丢弃，不影响判定", async () => {
    const out = await run(() => JSON.stringify({ type: "json_object", ...GOOD, 备注: "x" })).promise;
    expect(out.ok).toBe(true);
  });

  it("取值越界：重试一次，第二次合格就接受", async () => {
    const answers = [ok({ 脸部: "斜着" as never }), ok()];
    const { model, promise } = run((_req, i) => answers[i]);
    const out = await promise;
    expect(out).toMatchObject({ ok: true, attempts: 2 });
    expect(model.calls).toHaveLength(2);
  });

  it("两次都越界：失败即关闭", async () => {
    const out = await run(() => ok({ 主体: "外星人" as never })).promise;
    expect(out).toEqual({ ok: false, failure: "invalid_answer", attempts: 2 });
  });

  it("模型超时两次：失败即关闭，记下原因码", async () => {
    const out = await run(() => new ModelError("timeout", "超时")).promise;
    expect(out).toEqual({ ok: false, failure: "timeout", attempts: 2 });
  });

  it("模型返回空内容：重试一次再失败", async () => {
    const out = await run(() => new ModelError("empty_content", "空", undefined, 400)).promise;
    expect(out).toMatchObject({ ok: false, failure: "empty_content", attempts: 2 });
  });

  it("模型名不存在或配置错误：不重试", async () => {
    const a = await run(() => new ModelError("not_found", "没有这个模型", 404)).promise;
    const b = await run(() => new ModelError("config", "缺密钥")).promise;
    expect(a).toEqual({ ok: false, failure: "not_found", attempts: 1 });
    expect(b).toEqual({ ok: false, failure: "config", attempts: 1 });
  });

  it("调用方取消：抛 AbortError，不当作失败", async () => {
    const ctl = new AbortController();
    ctl.abort();
    const model = createScriptedModel({ handler: () => ok() });
    await expect(inspectPhoto({ model, jsonMode: "object", signal: ctl.signal }, cat(), cfg(), "data:x")).rejects.toMatchObject({ name: "AbortError" });
    expect(model.calls).toHaveLength(0);
  });

  it("模型适配器报 aborted 也翻译成 AbortError", async () => {
    const { promise } = run(() => new ModelError("aborted", "取消"));
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
  });

  it("不是模型错误的异常原样抛出（不吞程序错误）", async () => {
    const { promise } = run(() => {
      throw new TypeError("程序错误");
    });
    await expect(promise).rejects.toThrow("程序错误");
  });
});

describe("createVisionAdapter（质检接入）", () => {
  const make = (handler: Parameters<typeof createScriptedModel>[0]["handler"]) => {
    const model = createScriptedModel({ handler, provider: "relay", model: "m1" });
    return { model, adapter: createVisionAdapter({ model, clock }) };
  };

  it("合格照片：通过质检并抽取特征，返回合法的 FeaturesJSON", async () => {
    const { adapter, model } = make(route(ok(), extractAnswer(catSpec())));
    const f = await adapter.analyze("cat", photo);
    expect(featuresSchema.safeParse(f).success).toBe(true);
    expect(f).toMatchObject({ species: "cat", status: "ok", model: { provider: "relay", name: "m1", promptVersion: "vision-cat-v6" } });
    expect(f.features.length).toBeGreaterThan(0);
    expect(model.calls.map((c) => c.purpose).sort()).toEqual(["vision.extract", "vision.inspect"]);
    expect(f.quality).toMatchObject({ isTarget: true, single: true, frontal: true, sharp: true, safe: true, reasons: [] });
  });

  it("质检不过：rejected，原因码来自规则", async () => {
    const { adapter } = make(() => ok({ 只数: "2只及以上", 清晰: "很糊" }));
    const f = await adapter.analyze("cat", photo);
    expect(featuresSchema.safeParse(f).success).toBe(true);
    expect(f.status).toBe("rejected");
    expect(f.quality?.reasons).toEqual(["multiple_subjects", "blurry"]);
    expect(f.features).toEqual([]);
  });

  it("模型自检判定不宜内容：rejected，safe 为 false", async () => {
    const { adapter } = make(() => ok({ 不宜内容: true }));
    const f = await adapter.analyze("cat", photo);
    expect(f.status).toBe("rejected");
    expect(f.quality).toMatchObject({ safe: false, reasons: ["unsafe_content"] });
  });

  it("质检超时或模型不可用：失败即关闭，rejected 加 check_unavailable", async () => {
    const { adapter, model } = make(() => new ModelError("timeout", "超时"));
    const f = await adapter.analyze("cat", photo);
    expect(featuresSchema.safeParse(f).success).toBe(true);
    expect(f.status).toBe("rejected");
    expect(f.quality).toMatchObject({ safe: false, reasons: ["check_unavailable"] });
    expect(model.calls.filter((c) => c.purpose === "vision.inspect")).toHaveLength(2); // 重试一次
  });

  it("不是图片类型或空字节：unreadable，且不调用模型", async () => {
    const { adapter, model } = make(() => ok());
    const gif = await adapter.analyze("cat", { bytes: PNG, mimeType: "image/gif" });
    const empty = await adapter.analyze("cat", { bytes: new Uint8Array(), mimeType: "image/png" });
    expect(gif.quality?.reasons).toEqual(["unreadable"]);
    expect(empty.quality?.reasons).toEqual(["unreadable"]);
    expect(model.calls).toHaveLength(0);
  });

  it("没有 vision.json 的物种：直接 manual，不调用模型", async () => {
    const { adapter, model } = make(() => ok());
    const f = await adapter.analyze("fixture-dog", photo);
    expect(f).toMatchObject({ status: "manual", quality: null, features: [] });
    expect(model.calls).toHaveLength(0);
  });

  it("图片字节只出现在发给模型的请求里，不出现在返回值里", async () => {
    const { adapter } = make(route(ok(), extractAnswer(catSpec())));
    const f = await adapter.analyze("cat", photo);
    expect(JSON.stringify(f)).not.toContain(Buffer.from(PNG).toString("base64"));
  });
});

describe("加新物种只补数据：临时物种目录里的另一个物种", () => {
  let dir = "";
  const prevDir = process.env.SPECIES_DIR;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "species-"));
    const mk = (id: string, name: string, withVision: boolean) => {
      mkdirSync(path.join(dir, id), { recursive: true });
      writeFileSync(
        path.join(dir, id, "pack.json"),
        JSON.stringify({
          schemaVersion: 1,
          id,
          enabled: true,
          name,
          petTerm: name,
          lifespan: { minYears: 10, maxYears: 15 },
          lifeStages: [{ key: "a", label: "幼年", fromMonths: 0 }],
        }),
      );
      if (withVision) {
        writeFileSync(path.join(dir, id, "vision.json"), JSON.stringify({ schemaVersion: 1, promptVersion: `v-${id}`, inspect: { subjectHint: "" } }));
      }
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

  it("第二个物种用同一套代码：提示词里目标与易混物种互换", async () => {
    const model = createScriptedModel({ handler: () => ok({ 主体: "犬" }) });
    const adapter = createVisionAdapter({ model, clock });
    const f = await adapter.analyze("dog", photo);
    expect(f.status).toBe("manual");
    expect(f.quality?.isTarget).toBe(true);
    const system = (model.calls[0].messages[0].content as string) ?? "";
    expect(system).toContain("准备用于犬面相识别");
    expect(system).toContain("「犬」「猫」");
    expect(f.model.promptVersion).toBe("v-dog");
  });
});
