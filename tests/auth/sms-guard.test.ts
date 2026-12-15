import { afterEach, describe, expect, it } from "vitest";
import { createAuthGuard, createAuthService, createFakeSmsSender, loadAuthConfig, type AuthLimits } from "@/lib/auth";
import { fixedClock } from "@/lib/contracts";
import { nullLogger } from "@/lib/platform/log";
import { openDatabase, secondsUntilNextDay } from "@/lib/platform/sqlite";
import { resetRuntime } from "../helpers/api";
import { authApi, installAuthRuntime, PHONE } from "../helpers/auth";

afterEach(() => resetRuntime());

const OFF: AuthLimits = {
  cooldownSec: 0,
  perPhoneDaily: 0,
  perClientHourly: 0,
  perClientDaily: 0,
  clientPhonesDaily: 0,
  dailyBudget: 0,
  verifyPerClientHourly: 0,
};
const SECRET = "s".repeat(40);
const T0 = new Date("2026-12-15T04:00:00Z"); // 上海 12:00
const at = (sec: number) => new Date(T0.getTime() + sec * 1000);
const guardWith = (limits: Partial<AuthLimits>) => createAuthGuard(openDatabase(":memory:"), { ...OFF, ...limits }, SECRET);
const phone = (n: number) => `+86138000${String(n).padStart(5, "0")}`;

function denied(v: ReturnType<ReturnType<typeof guardWith>["admitSend"]>) {
  if (v.ok) throw new Error("本应被拒绝");
  return v;
}

describe("短信防刷：发码前的几道闸", () => {
  it("冷却：同一个号码两次之间要隔够，被拒的请求不顺延冷却，别的号码不受影响", () => {
    const g = guardWith({ cooldownSec: 60 });
    expect(g.admitSend(phone(1), "c1", at(0)).ok).toBe(true);
    const v = denied(g.admitSend(phone(1), "c1", at(10)));
    expect(v).toMatchObject({ reason: "cooldown", retryAfterSec: 50 });
    expect(v.message).toContain("50 秒");
    expect(denied(g.admitSend(phone(1), "c1", at(30)))).toMatchObject({ retryAfterSec: 30 }); // 倒计时照走，没被上一次拒绝顺延
    expect(g.admitSend(phone(2), "c1", at(10)).ok).toBe(true);
    expect(g.admitSend(phone(1), "c1", at(61)).ok).toBe(true);
  });

  it("号码日限：同一个号码一天最多 N 条，次日零点（上海）恢复", () => {
    const g = guardWith({ perPhoneDaily: 3 });
    for (let i = 0; i < 3; i++) expect(g.admitSend(phone(1), `c${i}`, at(i)).ok).toBe(true);
    const v = denied(g.admitSend(phone(1), "c9", at(10)));
    expect(v.reason).toBe("phone_daily");
    expect(v.retryAfterSec).toBe(secondsUntilNextDay(at(10)));
    expect(g.admitSend(phone(2), "c9", at(10)).ok).toBe(true);
    expect(g.admitSend(phone(1), "c9", at(10 + v.retryAfterSec + 1)).ok).toBe(true);
  });

  it("请求方小时限：一小时内最多 N 条，最早那条过了一小时就腾出名额", () => {
    const g = guardWith({ perClientHourly: 2 });
    expect(g.admitSend(phone(1), "c1", at(0)).ok).toBe(true);
    expect(g.admitSend(phone(2), "c1", at(600)).ok).toBe(true);
    const v = denied(g.admitSend(phone(3), "c1", at(1200)));
    expect(v.reason).toBe("client_hourly");
    expect(v.retryAfterSec).toBe(3600 - 1200); // 等最早那条满一小时
    expect(g.admitSend(phone(3), "c2", at(1200)).ok).toBe(true); // 别的来源不受影响
    expect(g.admitSend(phone(3), "c1", at(3601)).ok).toBe(true);
  });

  it("请求方日限", () => {
    const g = guardWith({ perClientDaily: 2 });
    expect(g.admitSend(phone(1), "c1", at(0)).ok).toBe(true);
    expect(g.admitSend(phone(1), "c1", at(4000)).ok).toBe(true);
    expect(denied(g.admitSend(phone(1), "c1", at(8000))).reason).toBe("client_daily");
    expect(g.admitSend(phone(1), "c2", at(8000)).ok).toBe(true);
  });

  it("换号限：一个来源一天最多给 N 个不同号码发码，给用过的号码再发不算新号码", () => {
    const g = guardWith({ clientPhonesDaily: 2 });
    expect(g.admitSend(phone(1), "c1", at(0)).ok).toBe(true);
    expect(g.admitSend(phone(2), "c1", at(1)).ok).toBe(true);
    expect(denied(g.admitSend(phone(3), "c1", at(2))).reason).toBe("client_phones");
    expect(g.admitSend(phone(1), "c1", at(3)).ok).toBe(true);
    expect(g.admitSend(phone(3), "c2", at(3)).ok).toBe(true);
  });

  it("全站预算：用完当天不再发，不分来源与号码，次日恢复", () => {
    const g = guardWith({ dailyBudget: 3 });
    for (let i = 0; i < 3; i++) expect(g.admitSend(phone(i), `c${i}`, at(i)).ok).toBe(true);
    const v = denied(g.admitSend(phone(9), "c9", at(10)));
    expect(v.reason).toBe("budget");
    expect(v.message).toContain("发送量已满");
    expect(g.admitSend(phone(9), "c9", at(10 + v.retryAfterSec + 1)).ok).toBe(true);
  });

  it("被拒绝的请求不记账：一道闸拒绝，不会占掉别的闸的额度", () => {
    const g = guardWith({ cooldownSec: 60, perClientDaily: 2 });
    expect(g.admitSend(phone(1), "c1", at(0)).ok).toBe(true);
    for (let i = 1; i <= 5; i++) expect(g.admitSend(phone(1), "c1", at(i)).ok).toBe(false); // 全被冷却挡住
    // 请求方日限只记了 1 条，所以这里还能再发一条
    expect(g.admitSend(phone(2), "c1", at(100)).ok).toBe(true);
    expect(denied(g.admitSend(phone(3), "c1", at(200))).reason).toBe("client_daily");
  });

  it("各项设为 0 就是不限", () => {
    const g = guardWith({});
    for (let i = 0; i < 200; i++) expect(g.admitSend(phone(i % 7), "c1", at(i)).ok).toBe(true);
  });

  it("校验：同一个来源一小时内最多 N 次", () => {
    const g = guardWith({ verifyPerClientHourly: 3 });
    for (let i = 0; i < 3; i++) expect(g.admitVerify("c1", at(i)).ok).toBe(true);
    const v = g.admitVerify("c1", at(10));
    expect(v).toMatchObject({ ok: false, reason: "verify_hourly" });
    expect(g.admitVerify("c2", at(10)).ok).toBe(true);
    expect(g.admitVerify("c1", at(3601)).ok).toBe(true);
  });

  it("库里只有号码的哈希，没有明文；清理会删掉两天前的事件", () => {
    const db = openDatabase(":memory:");
    const g = createAuthGuard(db, OFF, SECRET);
    g.admitSend("+8613800138000", "c1", at(0));
    const dump = JSON.stringify(db.prepare("SELECT * FROM auth_events").all());
    expect(dump).not.toContain("13800138000");
    expect(dump).toMatch(/"phone_hash":"[0-9a-f]{32}"/);
    // 换了密钥，同一个号码的哈希不同（冷却不会跨密钥生效，无所谓；这里只确认哈希带密钥）
    const other = openDatabase(":memory:");
    createAuthGuard(other, OFF, "t".repeat(40)).admitSend("+8613800138000", "c1", at(0));
    expect(JSON.stringify(other.prepare("SELECT phone_hash FROM auth_events").all())).not.toBe(JSON.stringify(db.prepare("SELECT phone_hash FROM auth_events").all()));

    expect(g.purge(at(24 * 3600))).toBe(0);
    expect(g.purge(at(3 * 24 * 3600))).toBe(1);
  });
});

describe("短信防刷：接到接口上", () => {
  const errorOf = async (res: Response) => ((await res.json()) as { error: { code: string; message: string } }).error;

  it("被拒：429、Retry-After、中文提示，而且没有发出短信", async () => {
    const h = installAuthRuntime({ env: { SMS_COOLDOWN_SEC: "60" } });
    expect((await authApi.sendCode(PHONE)).status).toBe(200);
    h.clock.set("2026-12-10T04:00:20Z"); // 过了 20 秒
    const res = await authApi.sendCode(PHONE);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("40");
    const err = await errorOf(res);
    expect(err.code).toBe("rate_limited");
    expect(err.message).toContain("40 秒");
    expect(h.outbox).toHaveLength(1);
    expect(h.logs.some((l) => l.includes("auth.send_denied") && l.includes("cooldown"))).toBe(true);

    h.clock.set("2026-12-10T04:01:01Z");
    expect((await authApi.sendCode(PHONE)).status).toBe(200);
    expect(h.outbox).toHaveLength(2);
  });

  it("按来源区分：不同的 X-Forwarded-For 各有各的额度", async () => {
    const h = installAuthRuntime({ env: { SMS_PER_CLIENT_HOURLY: "2" } });
    const from = (ip: string) => ({ "x-forwarded-for": ip });
    expect((await authApi.sendCode("13800000001", from("198.51.100.1"))).status).toBe(200);
    expect((await authApi.sendCode("13800000002", from("198.51.100.1"))).status).toBe(200);
    expect((await authApi.sendCode("13800000003", from("198.51.100.1"))).status).toBe(429);
    expect((await authApi.sendCode("13800000003", from("198.51.100.2"))).status).toBe(200);
    expect(h.outbox).toHaveLength(3);
  });

  it("短信通道发送失败也占额度：不能靠让发送失败来绕过限流", async () => {
    const h = installAuthRuntime({
      env: { SMS_COOLDOWN_SEC: "60" },
      sms: {
        provider: "broken",
        async send() {
          throw new Error("通道不可用");
        },
      },
    });
    expect((await authApi.sendCode(PHONE)).status).toBe(502);
    const again = await authApi.sendCode(PHONE);
    expect(again.status).toBe(429);
    expect(h.logs.filter((l) => l.includes("sms.send_failed"))).toHaveLength(1);
  });

  it("校验次数限制：超过后 429，不再碰验证码", async () => {
    const h = installAuthRuntime({ env: { AUTH_VERIFY_PER_CLIENT_HOURLY: "2" } });
    await authApi.sendCode(PHONE);
    const wrong = h.lastCode() === "000000" ? "111111" : "000000";
    expect((await authApi.verify(PHONE, wrong)).status).toBe(400);
    expect((await authApi.verify(PHONE, wrong)).status).toBe(400);
    const res = await authApi.verify(PHONE, h.lastCode()); // 第三次，哪怕码是对的也不处理
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).not.toBeNull();
    expect((await errorOf(res)).code).toBe("rate_limited");
    // 格式不对的校验请求在进闸之前就被拒，不占校验次数
    h.clock.set("2026-12-10T05:30:00Z");
    expect((await authApi.verify(PHONE, "abc")).status).toBe(400);
    expect((await authApi.verify(PHONE, h.lastCode())).status).toBe(200);
  });
});

describe("清理", () => {
  it("过期的验证码、会话与防刷事件会被清掉，没过期的留着", () => {
    const db = openDatabase(":memory:");
    const clock = fixedClock("2026-12-15T04:00:00Z");
    const svc = createAuthService({ db, config: loadAuthConfig({ SMS_COOLDOWN_SEC: "0" }), sms: createFakeSmsSender({ echo: false }), log: nullLogger, clock });
    db.exec(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u1', 'n', 'e@x.invalid', 0, 'x', 'x')`);
    const session = db.prepare(`INSERT INTO "session" (id, expiresAt, token, createdAt, updatedAt, userId) VALUES (?, ?, ?, 'x', 'x', 'u1')`);
    session.run("s-old", "2026-12-01T00:00:00.000Z", "t1");
    session.run("s-new", "2027-01-01T00:00:00.000Z", "t2");
    const code = db.prepare(`INSERT INTO verification (id, identifier, value, expiresAt, createdAt, updatedAt) VALUES (?, 'i', 'v', ?, 'x', 'x')`);
    code.run("v-old", "2026-12-14T00:00:00.000Z");
    code.run("v-new", "2026-12-16T00:00:00.000Z");
    db.prepare("INSERT INTO auth_events (kind, at, day, client) VALUES ('sms', ?, '2026-12-01', 'c')").run("2026-12-01T00:00:00.000Z");

    expect(svc.housekeep(clock.now())).toBe(3);
    expect((db.prepare(`SELECT id FROM "session"`).all() as { id: string }[]).map((r) => r.id)).toEqual(["s-new"]);
    expect((db.prepare("SELECT id FROM verification").all() as { id: string }[]).map((r) => r.id)).toEqual(["v-new"]);
    expect(svc.housekeep(clock.now())).toBe(0);
  });
});
