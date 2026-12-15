import { afterEach, describe, expect, it } from "vitest";
import type { ClaimResponse, ReadingListResponse } from "@/lib/auth";
import { api, catInput, createOk, resetRuntime } from "../helpers/api";
import { authApi, installAuthRuntime } from "../helpers/auth";

afterEach(() => resetRuntime());

const errorCode = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;
const listed = async (cookie?: string) => ((await (await authApi.readings(cookie)).json()) as ReadingListResponse).items;
const claimed = async (res: Response) => ((await res.json()) as ClaimResponse).results;

/** 带 cookie 创建一条结果。 */
async function createAs(cookie: string | undefined, over: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  const res = await api.create("cat", catInput(over), { ...(cookie ? { cookie } : {}), ...headers });
  expect(res.status).toBe(200);
  return (await res.json()) as { id: string; deleteToken: string };
}

describe("结果归属：登录后创建的结果归到账号名下", () => {
  it("登录后创建会出现在「我的结果」，匿名创建的不会；列表里没有生日与盘面", async () => {
    const h = installAuthRuntime();
    const { cookie } = await h.signIn();
    const mine = await createAs(cookie, { name: "雪团" });
    await createAs(undefined, { name: "路人猫" });

    const items = await listed(cookie);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: mine.id, species: "cat", status: "draft", name: "雪团" });
    expect(JSON.stringify(items)).not.toMatch(/2021|birth|pillars|deleteToken/);
    // 结果本身仍然凭编号就能看（分享链接照旧）
    expect((await api.get("cat", mine.id)).status).toBe(200);
  });

  it("没登录、账号功能关闭、跨站请求带着 cookie：都当匿名，结果不归任何账号", async () => {
    const h = installAuthRuntime();
    const { cookie } = await h.signIn();
    await createAs(cookie, {}, { origin: "https://evil.example" });
    expect(await listed(cookie)).toHaveLength(0);

    await h.signIn(); // 同一个账号再登录一次不影响
    await createAs(cookie, {}, { origin: "http://localhost" });
    expect(await listed(cookie)).toHaveLength(1);
  });

  it("退出登录后再创建就是匿名；账号关闭时创建照常", async () => {
    const h = installAuthRuntime();
    const { cookie } = await h.signIn();
    await authApi.signOut(cookie);
    await createAs(cookie);
    resetRuntime();

    installAuthRuntime({ env: { AUTH_METHODS: "" } });
    await createAs(cookie);
  });

  it("列表只给未过期的，按时间新的在前", async () => {
    const h = installAuthRuntime();
    const { cookie } = await h.signIn();
    const first = await createAs(cookie, { name: "先来" });
    h.clock.set("2026-12-11T04:00:00Z");
    const second = await createAs(cookie, { name: "后到" });
    expect((await listed(cookie)).map((r) => r.id)).toEqual([second.id, first.id]);

    h.clock.set("2027-06-08T12:00:00Z"); // 第一条（12-10 创建，保留 180 天，06-08 04:00 到期）已过期，第二条（12-11 创建）还有大半天
    expect((await listed(cookie)).map((r) => r.id)).toEqual([second.id]);
  });
});

describe("认领匿名结果", () => {
  it("凭编号与删除凭证认领：成功、重复认领不报错、认领后出现在列表里", async () => {
    const h = installAuthRuntime();
    const a = await createAs(undefined, { name: "本机一号" });
    const b = await createAs(undefined, { name: "本机二号" });
    const { cookie } = await h.signIn();

    const res = await authApi.claim(cookie, [
      { species: "cat", id: a.id, deleteToken: a.deleteToken },
      { species: "cat", id: b.id, deleteToken: b.deleteToken },
    ]);
    expect(res.status).toBe(200);
    expect(await claimed(res)).toEqual([
      { id: a.id, outcome: "claimed" },
      { id: b.id, outcome: "claimed" },
    ]);
    expect((await listed(cookie)).map((r) => r.name).sort()).toEqual(["本机一号", "本机二号"]);

    const again = await claimed(await authApi.claim(cookie, [{ species: "cat", id: a.id, deleteToken: a.deleteToken }]));
    expect(again).toEqual([{ id: a.id, outcome: "already" }]);
    expect(await listed(cookie)).toHaveLength(2);
  });

  it("每条各自出结果：令牌错、编号不存在、物种不认识都是 gone，不影响别的；别的账号认领已被认领的是 taken", async () => {
    const h = installAuthRuntime();
    const good = await createAs(undefined);
    const other = await createAs(undefined);
    const { cookie } = await h.signIn("13800138000");
    const { cookie: cookie2 } = await h.signIn("13900139000");

    const results = await claimed(
      await authApi.claim(cookie, [
        { species: "cat", id: good.id, deleteToken: good.deleteToken },
        { species: "cat", id: other.id, deleteToken: "x".repeat(32) },
        { species: "cat", id: "doesNotExist0000000", deleteToken: "x".repeat(32) },
        { species: "ferret", id: good.id, deleteToken: good.deleteToken },
      ]),
    );
    expect(results.map((r) => r.outcome)).toEqual(["claimed", "gone", "gone", "gone"]);

    // 别的账号拿着同一份凭证来：凭证对但已有主人
    expect(await claimed(await authApi.claim(cookie2, [{ species: "cat", id: good.id, deleteToken: good.deleteToken }]))).toEqual([{ id: good.id, outcome: "taken" }]);
    expect(await listed(cookie2)).toHaveLength(0);
    // 没认领成功的那条还是匿名的，原来的凭证照样能删
    expect((await api.del("cat", other.id, other.deleteToken)).status).toBe(204);
  });

  it("要登录；账号功能关闭是 404；只认同源；请求体不合规是 400", async () => {
    const h = installAuthRuntime();
    const rec = await createAs(undefined);
    const item = { species: "cat", id: rec.id, deleteToken: rec.deleteToken };

    const anon = await authApi.claim(undefined, [item]);
    expect(anon.status).toBe(401);
    expect(await errorCode(anon)).toBe("unauthorized");

    const { cookie } = await h.signIn();
    const cross = await authApi.claim(cookie, [item], { origin: "https://evil.example" });
    expect(cross.status).toBe(403);
    expect(await listed(cookie)).toHaveLength(0);

    const tooMany = Array.from({ length: 21 }, () => item);
    for (const bad of [[], tooMany, [{ species: "cat", id: rec.id }], [{ ...item, extra: 1 }], [{ ...item, id: "../etc" }], [{ ...item, deleteToken: "x" }], "nope"]) {
      const res = await authApi.claim(cookie, { items: bad });
      expect(res.status, JSON.stringify(bad).slice(0, 40)).toBe(400);
      expect(await errorCode(res)).toBe("invalid_input");
    }
    expect((await authApi.claim(cookie, [item])).status).toBe(200);
    resetRuntime();

    installAuthRuntime({ env: { AUTH_METHODS: "" } });
    const off = await authApi.claim(cookie, [item]);
    expect(off.status).toBe(404);
    expect(await errorCode(off)).toBe("auth_disabled");
  });

  it("账号名下的结果换设备也能删：不需要删除凭证，但只能删自己的", async () => {
    const h = installAuthRuntime();
    const { cookie } = await h.signIn("13800138000");
    const { cookie: other } = await h.signIn("13900139000");
    const mine = await createAs(cookie);
    const anon = await createAs(undefined);

    expect((await authApi.deleteOwned(undefined, "cat", mine.id)).status).toBe(401);
    expect((await authApi.deleteOwned(cookie, "cat", mine.id, { origin: "https://evil.example" })).status).toBe(403);
    expect((await authApi.deleteOwned(other, "cat", mine.id)).status).toBe(404); // 别人的
    expect((await authApi.deleteOwned(cookie, "cat", anon.id)).status).toBe(404); // 匿名的不归我
    expect((await api.get("cat", mine.id)).status).toBe(200);

    expect((await authApi.deleteOwned(cookie, "cat", mine.id)).status).toBe(204);
    expect((await api.get("cat", mine.id)).status).toBe(404);
    expect(await listed(cookie)).toHaveLength(0);
    expect((await authApi.deleteOwned(cookie, "cat", mine.id)).status).toBe(404);
  });

  it("名下的结果仍可凭删除凭证删除（老办法不受影响），删后列表里就没了", async () => {
    const h = installAuthRuntime();
    const { cookie } = await h.signIn();
    const rec = await createAs(cookie);
    expect(await listed(cookie)).toHaveLength(1);
    expect((await api.del("cat", rec.id, rec.deleteToken)).status).toBe(204);
    expect(await listed(cookie)).toHaveLength(0);
  });

  it("认领不会改动结果本身：认领前后取回的记录一样；整条链路在认领后仍可走", async () => {
    const h = installAuthRuntime();
    const rec = await createAs(undefined);
    const before = await (await api.get("cat", rec.id)).json();
    const { cookie } = await h.signIn();
    await authApi.claim(cookie, [{ species: "cat", id: rec.id, deleteToken: rec.deleteToken }]);
    expect(await (await api.get("cat", rec.id)).json()).toEqual(before);
    const created = await createOk("cat", catInput({ name: "新来的" }));
    expect(created.id).toBeTruthy();
  });
});

describe("注销账号", () => {
  it("账号、会话、名下的结果一起删；匿名的与别人的不动；同一个号码再登录是全新的账号", async () => {
    const h = installAuthRuntime();
    const { cookie, res } = await h.signIn("13800138000");
    const oldId = ((await res.json()) as { user: { id: string } }).user.id;
    const { cookie: other } = await h.signIn("13900139000");
    const mine = await createAs(cookie);
    const theirs = await createAs(other);
    const anon = await createAs(undefined);

    const out = await authApi.deleteAccount(cookie);
    expect(out.status).toBe(200);
    expect(out.headers.getSetCookie().join("\n")).toMatch(/maoxiang\.session_token=;/);
    expect(((await (await authApi.session(cookie)).json()) as { user: unknown }).user).toBeNull();
    expect((await api.get("cat", mine.id)).status).toBe(404);
    expect((await api.get("cat", theirs.id)).status).toBe(200);
    expect((await api.get("cat", anon.id)).status).toBe(200);
    expect(await listed(other)).toHaveLength(1);

    const again = await h.signIn("13800138000");
    const newId = ((await again.res.json()) as { user: { id: string } }).user.id;
    expect(newId).not.toBe(oldId);
    expect(await listed(again.cookie)).toHaveLength(0);
  });

  it("要登录、要明确写 confirm: true、只认同源；账号功能关闭是 404", async () => {
    const h = installAuthRuntime();
    expect((await authApi.deleteAccount(undefined)).status).toBe(401);
    const { cookie } = await h.signIn();
    for (const bad of [{}, { confirm: "true" }, { confirm: false }, []]) {
      const res = await authApi.deleteAccount(cookie, bad);
      expect(res.status, JSON.stringify(bad)).toBe(400);
    }
    expect((await authApi.deleteAccount(cookie, { confirm: true }, { origin: "https://evil.example" })).status).toBe(403);
    // 被拒的请求没有删掉账号
    expect(((await (await authApi.session(cookie)).json()) as { user: unknown }).user).not.toBeNull();
    resetRuntime();

    installAuthRuntime({ env: { AUTH_METHODS: "" } });
    expect((await authApi.deleteAccount(cookie)).status).toBe(404);
  });
});
