import { afterEach, describe, expect, it } from "vitest";
import type { FeaturesEditResponse, ReadingRecord } from "@/lib/contracts";
import { api, catInput, createOk, events, fakeJpeg, installRuntime, NO_TOKEN, resetRuntime } from "./helpers/api";
import { authApi, installAuthRuntime } from "./helpers/auth";

/** 草稿只有起盘的人能动：编号会随分享链接流出去，光有编号不算数。 */
afterEach(() => resetRuntime());

const pick = { features: [{ feature: "眼色", value: "金" }] };
const errorOf = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;
const record = async (id: string) => (await (await api.get("cat", id)).json()) as ReadingRecord;
const as = (cookie: string, over: Record<string, string> = NO_TOKEN) => ({ cookie, host: "localhost", ...over });
/** 三个会改草稿的动作，用同一套请求头 */
const attempts = (id: string, headers: Record<string, string>) => [
  () => api.features("cat", id, pick, headers),
  () => api.photo("cat", id, fakeJpeg(), "image/jpeg", headers),
  () => api.reading("cat", id, undefined, headers),
];

describe("不要求登录时：凭删除凭证认人", () => {
  it.each([
    ["没有凭证", NO_TOKEN],
    ["凭证不对", { "x-delete-token": "x".repeat(32) }],
  ])("%s：三个动作都是 403，草稿原样", async (_name, headers) => {
    installRuntime();
    const { id } = await createOk("cat", catInput());
    const before = await record(id);
    for (const act of attempts(id, headers)) {
      const res = await act();
      expect(res.status).toBe(403);
      expect(await errorOf(res)).toBe("forbidden");
    }
    expect(await record(id)).toEqual(before);
  });

  it("别的结果的凭证也不行；自己的凭证可以", async () => {
    installRuntime();
    const mine = await createOk("cat", catInput());
    const other = await createOk("cat", catInput());
    for (const act of attempts(mine.id, { "x-delete-token": other.deleteToken })) expect((await act()).status).toBe(403);
    for (const act of attempts(mine.id, { "x-delete-token": mine.deleteToken })) expect((await act()).status).toBe(200);
  });

  it("写好的结果谁都能重放（和分享链接看到的一样），但仍然改不了", async () => {
    installRuntime();
    const { id } = await createOk("cat", catInput());
    await events(await api.reading("cat", id));
    expect((await events(await api.reading("cat", id, undefined, NO_TOKEN))).map((e) => e.type)).toEqual(["lore", "reading", "done"]);
    expect((await api.features("cat", id, pick, NO_TOKEN)).status).toBe(403);
    expect((await api.features("cat", id, pick)).status).toBe(409);
  });
});

describe("要求登录时：账号名下的，或带着凭证", () => {
  const gated = () => installAuthRuntime({ env: { AUTH_REQUIRE_LOGIN: "1" } });

  it("主人换了设备（没有凭证）登录后照常；别的账号拿到编号也动不了，点数不扣", async () => {
    const h = gated();
    const owner = await h.signIn("13800138000");
    const stranger = await h.signIn("13900139000");
    const { id } = (await (await api.create("cat", catInput(), as(owner.cookie, {}))).json()) as { id: string };

    for (const act of attempts(id, as(stranger.cookie))) expect((await act()).status).toBe(403);
    expect((await record(id)).status).toBe("draft");
    const session = (await (await authApi.session(stranger.cookie)).json()) as { credits: { balance: number } };
    expect(session.credits.balance).toBe(15);

    for (const act of attempts(id, as(owner.cookie))) expect((await act()).status).toBe(200);
  });

  it("没登录又没有凭证：改面相说要先登录；带着凭证不用登录就能改", async () => {
    const h = gated();
    const { cookie } = await h.signIn();
    const { id } = (await (await api.create("cat", catInput(), as(cookie, {}))).json()) as { id: string };
    const res = await api.features("cat", id, pick, NO_TOKEN);
    expect(res.status).toBe(401);
    expect(await errorOf(res)).toBe("unauthorized");
    expect((await api.features("cat", id, pick)).status).toBe(200);
  });

  it("同一台设备上换了账号登录：凭证还在，可以接着生成，点数从现在登录的账号扣", async () => {
    const h = gated();
    const first = await h.signIn("13800138000");
    const second = await h.signIn("13900139000");
    const { id } = (await (await api.create("cat", catInput(), as(first.cookie, {}))).json()) as { id: string };
    await events(await api.reading("cat", id, undefined, as(second.cookie, {})));
    const balance = async (c: string) => ((await (await authApi.session(c)).json()) as { credits: { balance: number } }).credits.balance;
    expect([await balance(first.cookie), await balance(second.cookie)]).toEqual([15, 5]);
  });

  it("别的网站带着主人的 cookie 发来的改面相请求：当作没登录", async () => {
    const h = gated();
    const { cookie } = await h.signIn();
    const { id } = (await (await api.create("cat", catInput(), as(cookie, {}))).json()) as { id: string };
    expect((await api.features("cat", id, pick, { ...as(cookie), origin: "https://evil.example" })).status).toBe(401);
  });
});

describe("手改特征：存的是标准写法，改正计数不会无限长", () => {
  it("取值两头垫多少空白，存下来、计数里都是同一个", async () => {
    const h = installRuntime();
    const { id } = await createOk("cat", catInput());
    const seen = (await (await api.photo("cat", id, fakeJpeg())).json()) as { features: { feature: string; value: string }[] };
    const { feature, value } = seen.features[0];
    for (let i = 1; i <= 100; i++) {
      // 先改成垫了空白的「其他」，再改回去，每一轮都算一次纠正
      const res = await api.features("cat", id, { features: [{ feature, value: `${" ".repeat(i)}其他${"\u3000".repeat(i)}` }] });
      expect(res.status).toBe(200);
      if (i === 1) expect(((await res.json()) as FeaturesEditResponse).features.features).toEqual([{ feature, value: "其他", confidence: 1, source: "user" }]);
      await api.photo("cat", id, fakeJpeg());
    }
    const rows = h.rt.store.featureEditCounts("cat").filter((r) => r.feature === feature);
    expect(rows).toEqual([{ feature, from: value, to: "其他", count: 100 }]);
  });

  it("只差空白的两项算重复，只留一项", async () => {
    installRuntime();
    const { id } = await createOk("cat", catInput());
    const res = await api.features("cat", id, { features: [{ feature: "眼色", value: "金" }, { feature: "眼色", value: " 金 " }] });
    expect(((await res.json()) as FeaturesEditResponse).features.features).toHaveLength(1);
  });

  it("每天有次数上限（RATE_DAILY_EDIT），不合法的请求不占次数", async () => {
    installRuntime({ env: { RATE_DAILY_EDIT: "2" } });
    const { id } = await createOk("cat", catInput());
    expect((await api.features("cat", id, { nope: 1 })).status).toBe(400);
    expect((await api.features("cat", id, pick)).status).toBe(200);
    expect((await api.features("cat", id, pick)).status).toBe(200);
    const res = await api.features("cat", id, pick);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});
