import { expect, test } from "@playwright/test";
import { waitForCode } from "./support/sms-outbox";

// 账号接口走真实 HTTP、跑生产构建：打包后同一个模块可能有多份，错误类的 instanceof 会失灵（曾让契约错误全变 500），
// 账号错误用品牌标记判断，这里守着。APIRequestContext 自带 cookie 罐，等同一个浏览器会话。
const json = { "content-type": "application/json" };

test.describe("手机号验证码登录走真实 HTTP", () => {
  test("发码 → 登录 → 取会话 → 退出", async ({ request }) => {
    const phone = "13700000001";

    const anon = await request.get("/api/auth/session");
    expect(anon.status()).toBe(200);
    expect(await anon.json()).toEqual({ enabled: true, methods: ["phone"], user: null, credits: null });

    const sent = await request.post("/api/auth/send-code", { headers: json, data: { phone } });
    expect(sent.status()).toBe(200);
    expect(await sent.json()).toMatchObject({ ok: true, resendAfterSec: 60 });

    const code = await waitForCode(phone);
    const login = await request.post("/api/auth/verify", { headers: json, data: { phone, code } });
    expect(login.status()).toBe(200);
    const body = await login.json();
    expect(body.user.phoneMasked).toBe("137****0001");
    expect(JSON.stringify(body)).not.toContain(phone);
    expect(login.headers()["set-cookie"]).toMatch(/maoxiang\.session_token=.*HttpOnly/i);

    const me = await (await request.get("/api/auth/session")).json();
    expect(me.user.id).toBe(body.user.id);

    expect((await request.post("/api/auth/sign-out", { headers: json, data: {} })).status()).toBe(200);
    expect((await (await request.get("/api/auth/session")).json()).user).toBeNull();
  });

  test("错误走统一的错误体，不是 500", async ({ request }) => {
    const badPhone = await request.post("/api/auth/send-code", { headers: json, data: { phone: "123" } });
    expect(badPhone.status()).toBe(400);
    const err = (await badPhone.json()).error;
    expect(err.code).toBe("invalid_phone");
    expect(err.message).toMatch(/[一-鿿]/);

    const phone = "13700000002";
    await request.post("/api/auth/send-code", { headers: json, data: { phone } });
    const real = await waitForCode(phone);
    const wrong = real === "000000" ? "111111" : "000000";
    const bad = await request.post("/api/auth/verify", { headers: json, data: { phone, code: wrong } });
    expect(bad.status()).toBe(400);
    expect((await bad.json()).error.code).toBe("invalid_code");

    const cross = await request.post("/api/auth/send-code", { headers: { ...json, origin: "https://evil.example" }, data: { phone } });
    expect(cross.status()).toBe(403);
    expect((await cross.json()).error.code).toBe("forbidden");
  });

  test("防刷：同一个号码 60 秒内再要验证码被拒，带 Retry-After 与中文提示", async ({ request }) => {
    const phone = "13700000003";
    expect((await request.post("/api/auth/send-code", { headers: json, data: { phone } })).status()).toBe(200);
    const again = await request.post("/api/auth/send-code", { headers: json, data: { phone } });
    expect(again.status()).toBe(429);
    expect(Number(again.headers()["retry-after"])).toBeGreaterThan(0);
    const err = (await again.json()).error;
    expect(err.code).toBe("rate_limited");
    expect(err.message).toMatch(/秒后/);
  });

  test("认领匿名结果：匿名创建 → 登录 → 认领 → 出现在我的结果 → 换设备（不带凭证）也能删", async ({ request }) => {
    const phone = "13700000004";
    const created = await request.post("/api/cat/readings", {
      headers: json,
      data: { schemaVersion: 1, species: "cat", name: "认领测试", sex: "female", birth: { mode: "exact", year: 2021, month: 6, day: 15 } },
    });
    const { id, deleteToken } = await created.json();

    // 没登录：列表与认领都是 401
    expect((await request.get("/api/account/readings")).status()).toBe(401);
    expect((await request.post("/api/account/claim", { headers: json, data: { items: [{ species: "cat", id, deleteToken }] } })).status()).toBe(401);

    await request.post("/api/auth/send-code", { headers: json, data: { phone } });
    const code = await waitForCode(phone);
    expect((await request.post("/api/auth/verify", { headers: json, data: { phone, code } })).status()).toBe(200);

    const claim = await request.post("/api/account/claim", { headers: json, data: { items: [{ species: "cat", id, deleteToken }] } });
    expect(claim.status()).toBe(200);
    expect((await claim.json()).results).toEqual([{ id, outcome: "claimed" }]);
    const list = (await (await request.get("/api/account/readings")).json()).items;
    expect(list.map((r: { id: string }) => r.id)).toContain(id);

    // 删除名下的结果不需要删除凭证（换了设备也能删）
    expect((await request.delete(`/api/account/readings/cat/${id}`)).status()).toBe(204);
    expect((await request.get(`/api/cat/readings/${id}`)).status()).toBe(404);
    expect((await (await request.get("/api/account/readings")).json()).items.map((r: { id: string }) => r.id)).not.toContain(id);
  });

  test("没有别的账号接口：Better Auth 自带的路径一概不存在", async ({ request }) => {
    for (const p of ["/api/auth/sign-in/phone-number", "/api/auth/phone-number/send-otp", "/api/auth/get-session", "/api/auth/reset-password"]) {
      const res = await request.post(p, { headers: json, data: {} });
      expect(res.status(), p).toBe(404);
    }
  });
});
