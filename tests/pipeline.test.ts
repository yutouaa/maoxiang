import { afterEach, describe, expect, it } from "vitest";
import {
  MAX_PHOTO_BYTES,
  apiErrorSchema,
  checkEventSequence,
  checkReadingInvariants,
  featuresEditResponseSchema,
  featuresSchema,
  readingRecordSchema,
  type ReadingWriter,
  type StreamEvent,
} from "@/lib/contracts";
import { createMockReadingWriter } from "@/lib/platform/mocks/writer";
import { api, catInput, createOk, dogInput, events, fakeJpeg, installRuntime, resetRuntime } from "./helpers/api";

afterEach(() => resetRuntime());

async function expectError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  const body = apiErrorSchema.parse(await res.json());
  expect(body.error.code).toBe(code);
  expect(body.error.message).toMatch(/[一-鿿]/); // 中文
  return body;
}

describe("整条链路（狗桩物种，证明加物种不改主流程）", () => {
  it("创建 → 上传照片 → 手改特征 → 解读流 → 取记录 → 重放 → 删除", async () => {
    let writeCalls = 0;
    const inner = createMockReadingWriter();
    const writer: ReadingWriter = {
      write(ctx) {
        writeCalls++;
        return inner.write(ctx);
      },
    };
    installRuntime({ writer });

    const created = await createOk("fixture-dog", dogInput());
    expect(created.chart.species).toBe("fixture-dog");
    expect(created.chart.pillars.hour).toBeNull();
    expect(created.deleteToken.length).toBeGreaterThanOrEqual(16);

    // 照片：mock 看图按词表挑特征
    const photoRes = await api.photo("fixture-dog", created.id, fakeJpeg());
    expect(photoRes.status).toBe(200);
    const features = featuresSchema.parse(await photoRes.json());
    expect(features.species).toBe("fixture-dog");
    expect(features.features.length).toBeGreaterThan(0);

    // 手改：全量替换
    const editRes = await api.features("fixture-dog", created.id, { features: [{ feature: "毛色", value: "黑" }] });
    expect(editRes.status).toBe(200);
    const edit = featuresEditResponseSchema.parse(await editRes.json());
    expect(edit.features.status).toBe("manual");
    expect(edit.features.features.map(({ feature, value }) => ({ feature, value }))).toEqual([{ feature: "毛色", value: "黑" }]);
    expect(edit.lore.hits.map((h) => h.entryId)).toEqual(["fixture-dog-001"]);
    expect(edit.lore.hits[0].quote).toBe("测试条目甲：黑毛者宜守门户");

    // 解读流
    const stream = await api.reading("fixture-dog", created.id);
    expect(stream.status).toBe(200);
    expect(stream.headers.get("content-type")).toContain("application/x-ndjson");
    const evs = await events(stream);
    expect(checkEventSequence(evs)).toEqual([]);
    expect(evs.map((e) => e.type)[0]).toBe("lore");
    expect(evs.at(-1)).toEqual({ type: "done", data: { id: created.id, shareUrl: `/fixture-dog/r/${created.id}` } });
    const reading = (evs.find((e) => e.type === "reading") as Extract<StreamEvent, { type: "reading" }>).data;
    expect(reading.generatedBy).toBe("llm");
    expect(checkReadingInvariants(reading)).toEqual([]);
    expect(reading.citations[0].quote).toBe("测试条目甲：黑毛者宜守门户");
    expect(writeCalls).toBe(1);

    // 取记录：ready，不含生日
    const rec = readingRecordSchema.parse(await (await api.get("fixture-dog", created.id)).json());
    expect(rec.status).toBe("ready");
    expect(rec.reading).toEqual(reading);
    expect(rec.input).toEqual({ name: "旺财", sex: "female", mode: "exact" });
    expect(JSON.stringify(rec)).not.toContain("2021-06-15");

    // 再次解读：重放，不再调写作器
    const replay = await events(await api.reading("fixture-dog", created.id));
    expect(replay.map((e) => e.type)).toEqual(["lore", "reading", "done"]);
    expect(checkEventSequence(replay)).toEqual([]);
    expect(writeCalls).toBe(1);

    // 完成后不能再改
    await expectError(await api.features("fixture-dog", created.id, { features: [] }), 409, "conflict");
    await expectError(await api.photo("fixture-dog", created.id, fakeJpeg()), 409, "conflict");

    // 删除：错凭证 403，对凭证 204，之后 404
    await expectError(await api.del("fixture-dog", created.id, "wrong-token-wrong-token"), 403, "forbidden");
    await expectError(await api.del("fixture-dog", created.id), 403, "forbidden");
    expect((await api.del("fixture-dog", created.id, created.deleteToken)).status).toBe(204);
    await expectError(await api.get("fixture-dog", created.id), 404, "not_found");
    await expectError(await api.reading("fixture-dog", created.id), 404, "not_found");
  });

  it("猫的古籍引文逐字取自数据文件", async () => {
    installRuntime();
    const created = await createOk("cat", catInput());
    const edit = featuresEditResponseSchema.parse(
      await (await api.features("cat", created.id, { features: [{ feature: "眼色", value: "金" }] })).json(),
    );
    expect(edit.lore.hits.length).toBeGreaterThan(0);
    const evs = await events(await api.reading("cat", created.id));
    expect(checkEventSequence(evs)).toEqual([]);
    const reading = (evs.find((e) => e.type === "reading") as Extract<StreamEvent, { type: "reading" }>).data;
    expect(checkReadingInvariants(reading)).toEqual([]);
    expect(reading.citations.length).toBeGreaterThan(0);
    for (const c of reading.citations) expect(edit.lore.hits.find((h) => h.entryId === c.id)?.quote).toBe(c.quote);
  });

  it("两个物种互不可见：猫的结果编号在狗桩下取不到", async () => {
    installRuntime();
    const cat = await createOk("cat", catInput());
    await expectError(await api.get("fixture-dog", cat.id), 404, "not_found");
    await expectError(await api.reading("fixture-dog", cat.id), 404, "not_found");
    expect((await api.get("cat", cat.id)).status).toBe(200);
  });
});

describe("输入校验与错误码", () => {
  it("创建：未知物种、路径与物种不一致、坏 JSON、缺字段、多余字段、不存在的日期、未来日期、不安全的名字", async () => {
    installRuntime();
    await expectError(await api.create("ferret", catInput({ species: "ferret" })), 404, "unknown_species");
    await expectError(await api.create("cat", dogInput()), 400, "invalid_input");
    await expectError(await api.create("cat", "{坏"), 400, "invalid_input");
    await expectError(await api.create("cat", { species: "cat" }), 400, "invalid_input");
    await expectError(await api.create("cat", catInput({ extra: 1 })), 400, "invalid_input");
    await expectError(await api.create("cat", catInput({ birth: { mode: "exact", year: 2021, month: 2, day: 30 } })), 400, "invalid_input");
    await expectError(await api.create("cat", catInput({ birth: { mode: "exact", year: 2026, month: 12, day: 11 } })), 400, "invalid_input");
    await expectError(await api.create("cat", catInput({ name: "https://evil.example" })), 400, "invalid_input");
    await expectError(await api.create("cat", catInput({ name: "" })), 400, "invalid_input");
    await expectError(await api.create("cat", catInput({ name: "一二三四五六七八九十一二三" })), 400, "invalid_input");
  });

  it("三种生日模式都能建", async () => {
    installRuntime();
    expect((await createOk("cat", catInput({ birth: { mode: "adoption", year: 2024, month: 2, day: 4 } }))).chart.mode).toBe("adoption");
    const ym = await createOk("cat", catInput({ birth: { mode: "year_month", year: 2023, month: 3, adoption: { year: 2023, month: 5, day: 20 } } }));
    expect(ym.chart.mode).toBe("year_month");
    expect(ym.chart.pillars.day.source).toBe("substitute");
  });

  it("照片：太大 413、不是图片 422、类型与内容对不上 422、没带照片 400、记录不存在 404", async () => {
    installRuntime();
    const { id } = await createOk("cat", catInput());
    await expectError(await api.photo("cat", id, fakeJpeg("", MAX_PHOTO_BYTES + 1)), 413, "photo_too_large");
    await expectError(await api.photo("cat", id, new TextEncoder().encode("这不是图片".repeat(20))), 422, "photo_unreadable");
    await expectError(await api.photo("cat", id, fakeJpeg(), "image/png"), 422, "photo_unreadable");
    await expectError(await api.photo("cat", id, fakeJpeg(), "image/gif"), 422, "photo_unreadable");
    await expectError(await api.photo("cat", id, null), 400, "invalid_input");
    await expectError(await api.photo("cat", "doesNotExist0000000000", fakeJpeg()), 404, "not_found");
  });

  it("照片质检不过是 200，status 为 rejected，带原因码；之后仍可手选", async () => {
    installRuntime();
    const { id } = await createOk("cat", catInput());
    const res = await api.photo("cat", id, fakeJpeg("MOCK-REJECT:person_in_frame"));
    expect(res.status).toBe(200);
    const f = featuresSchema.parse(await res.json());
    expect(f.status).toBe("rejected");
    expect(f.quality?.reasons).toEqual(["person_in_frame"]);
    expect(f.features).toEqual([]);
    const edit = await api.features("cat", id, { features: [{ feature: "眼色", value: "金" }] });
    expect(edit.status).toBe(200);
    expect(featuresEditResponseSchema.parse(await edit.json()).features.status).toBe("manual");
  });

  it("手改特征：词表外的取值 400 invalid_features；形状不对 400；重复项合并", async () => {
    installRuntime();
    const { id } = await createOk("cat", catInput());
    const bad = await expectError(await api.features("cat", id, { features: [{ feature: "眼色", value: "不存在的颜色" }] }), 400, "invalid_features");
    expect(bad.error.message).toContain("眼色");
    await expectError(await api.features("cat", id, { features: "x" }), 400, "invalid_input");
    await expectError(await api.features("cat", id, { features: [{ feature: "眼色", value: "金", extra: 1 }] }), 400, "invalid_input");
    const ok = featuresEditResponseSchema.parse(
      await (await api.features("cat", id, { features: [{ feature: "眼色", value: "金" }, { feature: "眼色", value: "金" }] })).json(),
    );
    expect(ok.features.features).toHaveLength(1);
    const cleared = featuresEditResponseSchema.parse(await (await api.features("cat", id, { features: [] })).json());
    expect(cleared.features.features).toEqual([]);
    expect(cleared.lore.hits).toEqual([]);
  });

  it("手改：和模型识别完全一致就保留原状态与置信度；增、删、改任何一项都算手选", async () => {
    installRuntime();
    const { id } = await createOk("cat", catInput());
    const f = featuresSchema.parse(await (await api.photo("cat", id, fakeJpeg())).json());
    expect(f.features.length).toBeGreaterThan(1);
    const same = featuresEditResponseSchema.parse(
      await (await api.features("cat", id, { features: f.features.map(({ feature, value }) => ({ feature, value })) })).json(),
    );
    expect(same.features.features).toEqual(f.features);
    expect(same.features.status).toBe(f.status);

    // 删掉一项：保留下来的那项仍是模型识别的（置信度不变），但整体算手选
    const first = f.features[0];
    const dropped = featuresEditResponseSchema.parse(
      await (await api.features("cat", id, { features: [{ feature: first.feature, value: first.value }] })).json(),
    );
    expect(dropped.features.features).toEqual([first]);
    expect(dropped.features.status).toBe("manual");
  });

  it("记录过期后取不到，purgeExpired 清掉它们", async () => {
    const h = installRuntime({ env: { MODEL_MODE: "mock", RETENTION_DAYS: "7" } });
    const { id, expiresAt } = await createOk("cat", catInput());
    expect(expiresAt).toBe("2026-12-17T04:00:00.000Z");
    expect((await api.get("cat", id)).status).toBe(200);
    h.clock.set("2026-12-17T04:00:01Z");
    await expectError(await api.get("cat", id), 404, "not_found");
    expect(h.rt.orchestrator.purgeExpired()).toBe(1);
  });
});

describe("隐私：存储与日志里没有生日、照片、删除令牌", () => {
  it("记录里没有生日；日志里没有名字、生日、令牌、照片", async () => {
    const h = installRuntime();
    const created = await createOk("cat", catInput({ birth: { mode: "exact", year: 2019, month: 8, day: 23 }, name: "团团" }));
    await api.photo("cat", created.id, fakeJpeg("MOCK-REJECT:blurry"));
    await events(await api.reading("cat", created.id));
    await api.del("cat", created.id, created.deleteToken);

    const row = h.rt.store.get("cat", created.id, h.clock.now());
    expect(row).toBeNull(); // 已删除
    const logs = h.logs.join("\n");
    expect(logs.length).toBeGreaterThan(0);
    for (const secret of ["团团", "2019", "08-23", created.deleteToken, "MOCK-REJECT"]) expect(logs).not.toContain(secret);
  });

  it("存下来的行没有 birth 字段，删除令牌只存哈希", async () => {
    const h = installRuntime();
    const created = await createOk("cat", catInput({ birth: { mode: "exact", year: 2019, month: 8, day: 23 } }));
    const row = h.rt.store.get("cat", created.id, h.clock.now());
    expect(row).not.toBeNull();
    const text = JSON.stringify(row);
    expect(text).not.toMatch(/"birth":/);
    expect(text).not.toContain("2019");
    expect(text).not.toContain(created.deleteToken);
    expect(row?.deleteTokenHash).toMatch(/^[0-9a-f]{64}$/);
  });
});
