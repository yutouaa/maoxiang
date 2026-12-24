import { expect, test } from "@playwright/test";
import { checkEventSequence, checkReadingInvariants, parseEventLine, type StreamEvent } from "../lib/contracts";

// 走真实 HTTP、跑生产构建（next build 之后 next start）。这些是 vitest 里测不到的：
// 生产构建会把同一个模块打进多个 chunk，类的 instanceof 会失灵（曾让所有契约错误变成 500）。
const input = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  species: "cat",
  name: "雪团",
  sex: "female",
  birth: { mode: "exact", year: 2021, month: 6, day: 15 },
  ...over,
});

test.describe("API 的错误码走真实 HTTP", () => {
  test("坏请求体 400、未知物种 404、未知记录 404，错误体是约定的形状", async ({ request }) => {
    const bad = await request.post("/api/cat/readings", { data: { bad: 1 } });
    expect(bad.status()).toBe(400);
    expect((await bad.json()).error.code).toBe("invalid_input");

    const notJson = await request.post("/api/cat/readings", { headers: { "content-type": "application/json" }, data: "{坏" });
    expect(notJson.status()).toBe(400);

    const unknownSpecies = await request.post("/api/ferret/readings", { data: input({ species: "ferret" }) });
    expect(unknownSpecies.status()).toBe(404);
    expect((await unknownSpecies.json()).error.code).toBe("unknown_species");

    const missing = await request.get("/api/cat/readings/abcdefghijklmnop12345");
    expect(missing.status()).toBe(404);
    const body = await missing.json();
    expect(body.error.code).toBe("not_found");
    expect(body.error.message).toMatch(/[一-鿿]/);

    const future = await request.post("/api/cat/readings", { data: input({ birth: { mode: "exact", year: 2099, month: 1, day: 1 } }) });
    expect(future.status()).toBe(400);
  });
});

test.describe("整条链路走真实 HTTP", () => {
  test("创建 → 手改特征 → 解读事件流 → 取记录 → 重放 → 删除 → 404", async ({ request }) => {
    const created = await request.post("/api/cat/readings", { data: input() });
    expect(created.status()).toBe(200);
    const { id, deleteToken, chart } = await created.json();
    const owner = { "x-delete-token": deleteToken };
    expect(chart.pillars.hour).toBeNull();

    // 只有编号（点开分享链接的人）动不了草稿
    const data = { features: [{ feature: "眼色", value: "金" }] };
    expect((await request.put(`/api/cat/readings/${id}/features`, { data })).status()).toBe(403);
    expect((await request.post(`/api/cat/readings/${id}/reading`)).status()).toBe(403);

    const edit = await request.put(`/api/cat/readings/${id}/features`, { data, headers: owner });
    expect(edit.status()).toBe(200);
    expect((await edit.json()).lore.hits.length).toBeGreaterThan(0);

    const stream = await request.post(`/api/cat/readings/${id}/reading`, { headers: owner });
    expect(stream.status()).toBe(200);
    expect(stream.headers()["content-type"]).toContain("application/x-ndjson");
    const events: StreamEvent[] = (await stream.text()).split("\n").filter(Boolean).map(parseEventLine);
    expect(checkEventSequence(events)).toEqual([]);
    const reading = events.find((e) => e.type === "reading");
    expect(reading?.type === "reading" && checkReadingInvariants(reading.data)).toEqual([]);

    const record = await (await request.get(`/api/cat/readings/${id}`)).json();
    expect(record.status).toBe("ready");
    expect(JSON.stringify(record)).not.toMatch(/"birth":/);

    const replay = (await (await request.post(`/api/cat/readings/${id}/reading`)).text()).split("\n").filter(Boolean).map(parseEventLine);
    expect(replay.map((e) => e.type)).toEqual(["lore", "reading", "done"]);

    const wrong = await request.delete(`/api/cat/readings/${id}`, { headers: { "x-delete-token": "wrong-token-wrong-token" } });
    expect(wrong.status()).toBe(403);
    expect((await request.delete(`/api/cat/readings/${id}`, { headers: owner })).status()).toBe(204);
    expect((await request.get(`/api/cat/readings/${id}`)).status()).toBe(404);
  });

  test("照片：质检不过是 200 加 rejected；类型不对 422", async ({ request }) => {
    const { id, deleteToken } = await (await request.post("/api/cat/readings", { data: input() })).json();
    const headers = { "x-delete-token": deleteToken };
    const jpeg = Buffer.alloc(256);
    jpeg.set([0xff, 0xd8, 0xff, 0xe0], 0);
    jpeg.write("MOCK-REJECT:blurry", 4, "latin1");
    const rejected = await request.post(`/api/cat/readings/${id}/photo`, { headers, multipart: { photo: { name: "p.jpg", mimeType: "image/jpeg", buffer: jpeg } } });
    expect(rejected.status()).toBe(200);
    const f = await rejected.json();
    expect(f.status).toBe("rejected");
    expect(f.quality.reasons).toEqual(["blurry"]);

    const notImage = await request.post(`/api/cat/readings/${id}/photo`, {
      headers,
      multipart: { photo: { name: "p.jpg", mimeType: "image/jpeg", buffer: Buffer.from("不是图片".repeat(30)) } },
    });
    expect(notImage.status()).toBe(422);
    expect((await notImage.json()).error.code).toBe("photo_unreadable");
  });
});
