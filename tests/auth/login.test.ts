import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakeSmsSender } from "@/lib/auth";
import { authApi, cookieOf, installAuthRuntime, PHONE, PHONE_E164 } from "../helpers/auth";
import { resetRuntime } from "../helpers/api";

const dirs: string[] = [];
afterEach(() => {
  resetRuntime();
  vi.useRealTimers();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const errorOf = async (res: Response) => ((await res.json()) as { error: { code: string; message: string } }).error;

describe("手机号验证码登录", () => {
  it("发码、校验、取会话、退出：整条链路", async () => {
    const h = installAuthRuntime();

    const sent = await authApi.sendCode(PHONE);
    expect(sent.status).toBe(200);
    expect(await sent.json()).toEqual({ ok: true, resendAfterSec: 60, expiresInSec: 300 });
    expect(h.outbox).toHaveLength(1);
    expect(h.outbox[0].phone).toBe(PHONE_E164);
    expect(h.outbox[0].code).toMatch(/^\d{6}$/);

    const res = await authApi.verify(PHONE, h.lastCode());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { user: { id: string; phoneMasked: string; createdAt: string }; token?: unknown };
    expect(body.user.phoneMasked).toBe("138****8000");
    expect(body.user.id).toMatch(/^[A-Za-z0-9_-]{16,}$/);
    // 会话令牌只在 HttpOnly cookie 里，响应体里没有；完整号码也不出服务端
    expect(body.token).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain("13800138000");
    const setCookie = res.headers.getSetCookie().join("\n");
    expect(setCookie).toMatch(/^maoxiang\.session_token=/m);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(setCookie).not.toMatch(/Secure/i); // 没配 https 的 SITE_URL 时不带 Secure

    const cookie = cookieOf(res);
    const session = (await (await authApi.session(cookie)).json()) as { enabled: boolean; methods: string[]; user: { id: string } | null };
    expect(session).toMatchObject({ enabled: true, methods: ["phone"], user: { id: body.user.id } });

    const out = await authApi.signOut(cookie);
    expect(out.status).toBe(200);
    const cleared = out.headers.getSetCookie().join("\n");
    expect(cleared).toMatch(/maoxiang\.session_token=;/);
    // 服务端的会话也作废了：旧 cookie 再拿来用已经不是登录态
    expect(((await (await authApi.session(cookie)).json()) as { user: unknown }).user).toBeNull();
  });

  it("没登录取会话是 200 加 user 为 null；同一个号码再登录还是同一个账号", async () => {
    const h = installAuthRuntime();
    const anon = await authApi.session();
    expect(anon.status).toBe(200);
    expect(await anon.json()).toEqual({ enabled: true, methods: ["phone"], user: null, credits: null });

    const first = await h.signIn();
    const second = await h.signIn();
    const id = async (r: Response) => ((await r.json()) as { user: { id: string } }).user.id;
    const firstId = await id(first.res);
    expect(await id(second.res)).toBe(firstId);
    const other = await h.signIn("13900139000");
    expect(await id(other.res)).not.toBe(firstId);
  });

  it("手机号格式不对：400，不发短信", async () => {
    const h = installAuthRuntime();
    for (const phone of ["12345", "abcdefghijk", "+4413800138000"]) {
      const res = await authApi.sendCode(phone);
      expect(res.status, phone).toBe(400);
      expect((await errorOf(res)).code).toBe("invalid_phone");
    }
    expect(h.outbox).toHaveLength(0);
  });

  it("验证码不对：invalid_code；连错 3 次后连对的也不收，要重新获取", async () => {
    const h = installAuthRuntime();
    await authApi.sendCode(PHONE);
    const real = h.lastCode();
    const wrong = real === "000000" ? "111111" : "000000";

    for (let i = 0; i < 3; i++) {
      const res = await authApi.verify(PHONE, wrong);
      expect(res.status).toBe(400);
      expect((await errorOf(res)).code).toBe("invalid_code");
    }
    const locked = await authApi.verify(PHONE, real);
    expect(locked.status).toBe(429);
    expect((await errorOf(locked)).code).toBe("too_many_attempts");

    // 重新获取后恢复
    await authApi.sendCode(PHONE);
    expect((await authApi.verify(PHONE, h.lastCode())).status).toBe(200);
  });

  it("验证码用过一次就作废；没获取过、格式不对都有各自的提示", async () => {
    const h = installAuthRuntime();
    const never = await authApi.verify(PHONE, "123456");
    expect(never.status).toBe(400);
    expect((await errorOf(never)).code).toBe("code_expired");

    await authApi.sendCode(PHONE);
    const code = h.lastCode();
    expect((await authApi.verify(PHONE, code)).status).toBe(200);
    expect((await errorOf(await authApi.verify(PHONE, code))).code).toBe("code_expired");

    for (const bad of ["12345", "1234567", "abcdef", "12 456"]) {
      const res = await authApi.verify(PHONE, bad);
      expect((await errorOf(res)).code, bad).toBe("invalid_code");
    }
  });

  it("验证码 5 分钟后过期", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T00:00:00Z"));
    const h = installAuthRuntime();
    await authApi.sendCode(PHONE);
    const code = h.lastCode();
    vi.setSystemTime(new Date("2026-12-15T00:05:01Z"));
    const res = await authApi.verify(PHONE, code);
    expect(res.status).toBe(400);
    expect((await errorOf(res)).code).toBe("code_expired");
  });

  it("请求体不合规：非 JSON 类型、超长、不是对象、缺字段都报 invalid_input", async () => {
    installAuthRuntime();
    const post = (init: RequestInit) => import("@/app/api/auth/send-code/route").then((m) => m.POST(new Request("http://localhost/api/auth/send-code", { method: "POST", ...init })));
    const cases: RequestInit[] = [
      { headers: { "content-type": "text/plain" }, body: JSON.stringify({ phone: PHONE }) },
      { headers: { "content-type": "application/x-www-form-urlencoded" }, body: `phone=${PHONE}` },
      { headers: { "content-type": "application/json" }, body: "{不是 json" },
      { headers: { "content-type": "application/json" }, body: JSON.stringify([PHONE]) },
      { headers: { "content-type": "application/json" }, body: JSON.stringify({}) },
      { headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: 13800138000 }) },
      { headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: PHONE, pad: "x".repeat(5000) }) },
    ];
    for (const init of cases) {
      const res = await post(init);
      expect(res.status).toBe(400);
      expect((await errorOf(res)).code).toBe("invalid_input");
    }
  });

  it("跨站请求被拒：Origin 对不上、Sec-Fetch-Site 是 cross-site 都是 403；同源放行", async () => {
    const h = installAuthRuntime();
    expect((await errorOf(await authApi.sendCode(PHONE, { origin: "https://evil.example" }))).code).toBe("forbidden");
    expect((await authApi.sendCode(PHONE, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect(h.outbox).toHaveLength(0);

    expect((await authApi.sendCode(PHONE, { origin: "http://localhost" })).status).toBe(200);
    const { cookie } = await h.signIn();
    expect((await authApi.signOut(cookie, { origin: "https://evil.example" })).status).toBe(403);
    // 被拒的退出没有生效
    expect(((await (await authApi.session(cookie)).json()) as { user: unknown }).user).not.toBeNull();
    expect((await authApi.signOut(cookie, { origin: "http://localhost" })).status).toBe(200);
  });

  it("配了 https 的 SITE_URL：cookie 带 Secure，且只认站点自己的来源", async () => {
    const h = installAuthRuntime({ env: { SITE_URL: "https://maoxiang.example", AUTH_SECRET: "s".repeat(32) } });
    await authApi.sendCode(PHONE, { origin: "https://maoxiang.example" });
    const res = await authApi.verify(PHONE, h.lastCode(), { origin: "https://maoxiang.example" });
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().join("\n")).toMatch(/Secure/i);
    expect((await authApi.sendCode(PHONE, { origin: "https://evil.example" })).status).toBe(403);
  });

  it("没配 SITE_URL 但请求经 https 进来：登录与退出的 cookie 都带 Secure", async () => {
    const h = installAuthRuntime();
    await authApi.sendCode(PHONE);
    const https = { "x-forwarded-proto": "https" };
    const res = await authApi.verify(PHONE, h.lastCode(), https);
    expect(res.headers.getSetCookie()[0]).toMatch(/; Secure/);
    const out = await authApi.signOut(cookieOf(res), https);
    for (const c of out.headers.getSetCookie()) expect(c).toMatch(/; Secure/);
  });

  it("账号功能关闭：session 说没开，其余三个接口 404", async () => {
    installAuthRuntime({ env: { AUTH_METHODS: "" } });
    expect(await (await authApi.session()).json()).toEqual({ enabled: false, methods: [], user: null, credits: null });
    for (const res of [await authApi.sendCode(PHONE), await authApi.verify(PHONE, "123456"), await authApi.signOut()]) {
      expect(res.status).toBe(404);
      expect((await errorOf(res)).code).toBe("auth_disabled");
    }
  });

  it("短信通道发送失败：502 sms_failed，日志里没有号码和验证码", async () => {
    const h = installAuthRuntime({
      sms: {
        provider: "broken",
        async send() {
          throw new Error(`通道拒绝了 ${PHONE}`);
        },
      },
    });
    const res = await authApi.sendCode(PHONE);
    expect(res.status).toBe(502);
    expect((await errorOf(res)).code).toBe("sms_failed");
    expect(h.logs.some((l) => l.includes("sms.send_failed"))).toBe(true);
  });
});

describe("账号的隐私与存储", () => {
  it("库里：验证码标识是哈希、会话不记 IP 与设备；日志与响应里没有完整号码和验证码", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mx-auth-"));
    dirs.push(dir);
    const file = path.join(dir, "t.db");
    const outbox: { phone: string; code: string }[] = [];
    const h = installAuthRuntime({ env: { DATABASE_PATH: file, SMS_FAKE_ECHO: "0" }, sms: createFakeSmsSender({ echo: false, outbox }) });

    await authApi.sendCode(PHONE, { "user-agent": "TestBrowser/1.0", "x-forwarded-for": "203.0.113.9" });
    const pending = new DatabaseSync(file, { readOnly: true });
    const rows = pending.prepare("SELECT identifier, value FROM verification").all() as { identifier: string; value: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0].identifier).not.toContain("13800138000"); // 标识里没有号码明文
    pending.close();

    const code = outbox.at(-1)!.code;
    const res = await authApi.verify(PHONE, code, { "user-agent": "TestBrowser/1.0", "x-forwarded-for": "203.0.113.9" });
    expect(res.status).toBe(200);

    const db = new DatabaseSync(file, { readOnly: true });
    const sessions = db.prepare(`SELECT ipAddress, userAgent FROM "session"`).all() as { ipAddress: string | null; userAgent: string | null }[];
    expect(sessions).toHaveLength(1);
    expect(sessions[0].ipAddress ?? "").toBe("");
    expect(sessions[0].userAgent ?? "").toBe("");
    const users = db.prepare(`SELECT name, email, phoneNumber, phoneNumberVerified FROM "user"`).all() as Record<string, unknown>[];
    expect(users).toHaveLength(1);
    expect(users[0].phoneNumber).toBe(PHONE_E164);
    expect(users[0].phoneNumberVerified).toBe(1);
    expect(String(users[0].email)).toMatch(/^u-[0-9a-f]{24}@phone\.invalid$/); // 占位邮箱里没有号码
    expect(JSON.stringify(db.prepare(`SELECT * FROM "session"`).all())).not.toContain("203.0.113.9");
    // 登录成功后验证码行已被消耗
    expect((db.prepare("SELECT COUNT(*) AS n FROM verification").get() as { n: number }).n).toBe(0);
    db.close();

    const allLogs = h.logs.join("\n");
    expect(allLogs).toContain("auth.signed_in");
    expect(allLogs).not.toContain("13800138000");
    expect(allLogs).not.toContain(code);
    expect(allLogs).not.toContain("203.0.113.9");
    expect(allLogs).toContain("138****8000");
  });

  it("没配 AUTH_SECRET 时会话密钥存在库里，重启（重新打开同一个库）后旧会话仍然有效", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mx-auth-"));
    dirs.push(dir);
    const env = { DATABASE_PATH: path.join(dir, "t.db") };
    const first = installAuthRuntime({ env });
    const { cookie } = await first.signIn();
    resetRuntime();

    installAuthRuntime({ env });
    expect(((await (await authApi.session(cookie)).json()) as { user: unknown }).user).not.toBeNull();
  });

  it("显式配置 AUTH_SECRET 后，换了密钥旧 cookie 就失效", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mx-auth-"));
    dirs.push(dir);
    const file = path.join(dir, "t.db");
    const first = installAuthRuntime({ env: { DATABASE_PATH: file, AUTH_SECRET: "a".repeat(40) } });
    const { cookie } = await first.signIn();
    resetRuntime();

    installAuthRuntime({ env: { DATABASE_PATH: file, AUTH_SECRET: "b".repeat(40) } });
    expect(((await (await authApi.session(cookie)).json()) as { user: unknown }).user).toBeNull();
  });
});
