import { describe, expect, it } from "vitest";
import { fixedClock, type Clock, type ModelUsage } from "@/lib/contracts";
import { createSqliteBudget, tokensOf, withUsageMeter } from "@/lib/platform/budget";
import { loadPlatformConfig, ConfigError } from "@/lib/platform/config";
import { createRequestGuard, type LimitsConfig } from "@/lib/platform/limits";
import { createScriptedModel } from "@/lib/platform/model";
import { dayKey, openDatabase, secondsUntilNextDay } from "@/lib/platform/sqlite";

function mutableClock(iso: string): Clock & { set(iso: string): void } {
  let c = fixedClock(iso);
  return { now: () => c.now(), set: (v) => (c = fixedClock(v)) };
}

const LIMITS: LimitsConfig = { dailyLimits: { create: 2, photo: 1, reading: 2, edit: 2 }, concurrency: { photo: 1, reading: 2 } };

describe("按上海日历日分日", () => {
  it("dayKey 与距离零点的秒数", () => {
    expect(dayKey(new Date("2026-12-10T15:59:59Z"))).toBe("2026-12-10"); // 上海 23:59:59
    expect(dayKey(new Date("2026-12-10T16:00:00Z"))).toBe("2026-12-11"); // 上海 00:00:00
    expect(secondsUntilNextDay(new Date("2026-12-10T15:59:00Z"))).toBe(60);
    expect(secondsUntilNextDay(new Date("2026-12-10T16:00:00Z"))).toBe(86400);
  });
});

describe("请求准入（每日限额与并发上限）", () => {
  it("每个请求方每天各类请求有上限；超了给出等到次日零点的秒数；次日恢复", () => {
    const clock = mutableClock("2026-12-10T10:00:00Z"); // 上海 18:00
    const guard = createRequestGuard(openDatabase(":memory:"), clock, LIMITS);
    expect(guard.admit("create", { client: "A" }).ok).toBe(true);
    expect(guard.admit("create", { client: "A" }).ok).toBe(true);
    const third = guard.admit("create", { client: "A" });
    expect(third).toEqual({ ok: false, retryAfterSec: 6 * 3600 });
    // 另一个请求方、另一类请求不受影响
    expect(guard.admit("create", { client: "B" }).ok).toBe(true);
    expect(guard.admit("photo", { client: "A" }).ok).toBe(true);
    clock.set("2026-12-10T16:00:01Z"); // 上海次日
    expect(guard.admit("create", { client: "A" }).ok).toBe(true);
  });

  it("限额为 0 表示不限", () => {
    const guard = createRequestGuard(openDatabase(":memory:"), mutableClock("2026-12-10T10:00:00Z"), {
      dailyLimits: { create: 0, photo: 0, reading: 0, edit: 0 },
      concurrency: { photo: 0, reading: 0 },
    });
    for (let i = 0; i < 100; i++) expect(guard.admit("create", { client: "A" }).ok).toBe(true);
    for (let i = 0; i < 20; i++) expect(guard.admit("reading", { client: "A" }).ok).toBe(true);
  });

  it("全局并发上限：占满后拒绝并建议几秒后重试，释放后恢复；释放幂等", () => {
    const guard = createRequestGuard(openDatabase(":memory:"), mutableClock("2026-12-10T10:00:00Z"), {
      dailyLimits: { create: 0, photo: 0, reading: 0, edit: 0 },
      concurrency: { photo: 1, reading: 2 },
    });
    const a = guard.admit("reading", { client: "A" });
    const b = guard.admit("reading", { client: "B" });
    expect(a.ok && b.ok).toBe(true);
    const c = guard.admit("reading", { client: "C" });
    expect(c).toEqual({ ok: false, retryAfterSec: 5 });
    if (a.ok) {
      a.release();
      a.release(); // 重复释放不会多放名额
    }
    expect(guard.admit("reading", { client: "C" }).ok).toBe(true);
    expect(guard.admit("reading", { client: "D" }).ok).toBe(false);
    // 照片与解读各自计数
    expect(guard.admit("photo", { client: "A" }).ok).toBe(true);
    expect(guard.admit("photo", { client: "B" }).ok).toBe(false);
  });

  it("被日限拒绝的请求不占并发名额", () => {
    const guard = createRequestGuard(openDatabase(":memory:"), mutableClock("2026-12-10T10:00:00Z"), {
      dailyLimits: { create: 0, photo: 0, reading: 1, edit: 0 },
      concurrency: { photo: 0, reading: 1 },
    });
    const first = guard.admit("reading", { client: "A" });
    expect(first.ok).toBe(true);
    if (first.ok) first.release();
    expect(guard.admit("reading", { client: "A" }).ok).toBe(false); // 日限
    expect(guard.admit("reading", { client: "B" }).ok).toBe(true); // 名额没被泄漏
  });

  it("被并发限拒绝的请求不烧日配额：名额放出来之后同一个请求方还能用满日限", () => {
    const guard = createRequestGuard(openDatabase(":memory:"), mutableClock("2026-12-10T10:00:00Z"), {
      dailyLimits: { create: 0, photo: 0, reading: 2, edit: 0 },
      concurrency: { photo: 0, reading: 1 },
    });
    const holder = guard.admit("reading", { client: "B" }); // 占满唯一的并发名额
    expect(holder.ok).toBe(true);
    // A 连续被并发限拒绝很多次，不应该消耗 A 的每日 2 次
    for (let i = 0; i < 5; i++) expect(guard.admit("reading", { client: "A" })).toEqual({ ok: false, retryAfterSec: 5 });
    if (holder.ok) holder.release();
    const a1 = guard.admit("reading", { client: "A" });
    expect(a1.ok).toBe(true);
    if (a1.ok) a1.release();
    const a2 = guard.admit("reading", { client: "A" });
    expect(a2.ok).toBe(true);
    if (a2.ok) a2.release();
    expect(guard.admit("reading", { client: "A" }).ok).toBe(false); // 真用了两次，第三次才被日限拒绝
  });

  it("计数落在库里：重开后仍然有效", () => {
    const db = openDatabase(":memory:");
    const clock = mutableClock("2026-12-10T10:00:00Z");
    const g1 = createRequestGuard(db, clock, LIMITS);
    g1.admit("create", { client: "A" });
    g1.admit("create", { client: "A" });
    const g2 = createRequestGuard(db, clock, LIMITS);
    expect(g2.admit("create", { client: "A" }).ok).toBe(false);
  });
});

describe("每日预算熔断", () => {
  it("累计到预算就跳闸，次日零点恢复；预算为 0 不限", () => {
    const db = openDatabase(":memory:");
    const b = createSqliteBudget(db, 1000);
    const t = new Date("2026-12-10T10:00:00Z");
    expect(b.tripped(t)).toBe(false);
    b.record(600, t);
    expect(b.tripped(t)).toBe(false);
    b.record(400, t);
    expect(b.tripped(t)).toBe(true);
    expect(b.tripped(new Date("2026-12-10T16:00:00Z"))).toBe(false);
    expect(createSqliteBudget(db, 1000).tripped(t)).toBe(true); // 重建后仍然跳闸（落库）
    const unlimited = createSqliteBudget(db, 0);
    unlimited.record(10_000_000, t);
    expect(unlimited.tripped(t)).toBe(false);
  });

  it("token 折算：优先总数，其次分项，再其次按字数估", () => {
    const u = (o: Partial<ModelUsage>): ModelUsage => ({ promptTokens: null, completionTokens: null, reasoningTokens: null, totalTokens: null, ...o });
    expect(tokensOf(u({ totalTokens: 50, promptTokens: 1 }), 999)).toBe(50);
    expect(tokensOf(u({ promptTokens: 10, completionTokens: 20 }), 999)).toBe(30);
    expect(tokensOf(null, 300)).toBe(200);
  });

  it("用量计量：非流式与流式调用结束后计入预算；流中途取消也计入", async () => {
    const db = openDatabase(":memory:");
    const budget = createSqliteBudget(db, 1_000_000);
    const now = () => new Date("2026-12-10T10:00:00Z");
    const inner = createScriptedModel({ handler: () => ({ text: "一二三四五六七八九十", usage: { totalTokens: 100 } }), chunkSize: 2 });
    const model = withUsageMeter(inner, budget, now);
    const used = () => (db.prepare("SELECT tokens, calls FROM usage_daily").get() as { tokens: number; calls: number } | undefined) ?? { tokens: 0, calls: 0 };

    await model.complete({ purpose: "t", messages: [{ role: "user", content: "x" }] });
    expect(used()).toEqual({ tokens: 100, calls: 1 });
    for await (const _ of model.stream({ purpose: "t", messages: [{ role: "user", content: "x" }] })) void _;
    expect(used()).toEqual({ tokens: 200, calls: 2 });

    const it = model.stream({ purpose: "t", messages: [{ role: "user", content: "x".repeat(30) }] })[Symbol.asyncIterator]();
    await it.next(); // 收到一块就取消
    await it.return?.(undefined);
    expect(used().calls).toBe(3);
    expect(used().tokens).toBeGreaterThan(200);
  });
});

describe("平台配置", () => {
  it("缺省值", () => {
    const c = loadPlatformConfig({});
    expect(c).toMatchObject({
      databasePath: ".data/maoxiang.db",
      retentionDays: 180,
      dailyLimits: { create: 30, photo: 30, reading: 20, edit: 300 },
      concurrency: { photo: 4, reading: 8 },
      dailyTokenBudget: 2_000_000,
      credits: true,
    });
  });

  it("CREDITS_ENABLED：0 关、1 或空开，别的值启动就报错", () => {
    expect([undefined, "", "1", "0"].map((v) => loadPlatformConfig({ CREDITS_ENABLED: v }).credits)).toEqual([true, true, true, false]);
    expect(() => loadPlatformConfig({ CREDITS_ENABLED: "off" })).toThrow(/CREDITS_ENABLED/);
  });

  it("可覆盖；0 表示不限", () => {
    const c = loadPlatformConfig({ DATABASE_PATH: "D:/data/m.db", RETENTION_DAYS: "7", RATE_DAILY_READING: "0", DAILY_TOKEN_BUDGET: "0", MAX_CONCURRENT_READINGS: "2" });
    expect(c).toMatchObject({ databasePath: "D:/data/m.db", retentionDays: 7, dailyLimits: { reading: 0 }, dailyTokenBudget: 0, concurrency: { reading: 2 } });
  });

  it("不合法的取值一次报全，只写变量名", () => {
    try {
      loadPlatformConfig({ RETENTION_DAYS: "0", RATE_DAILY_CREATE: "abc", DAILY_TOKEN_BUDGET: "-1" });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      const text = (e as ConfigError).problems.join("\n");
      for (const n of ["RETENTION_DAYS", "RATE_DAILY_CREATE", "DAILY_TOKEN_BUDGET"]) expect(text).toContain(n);
    }
  });
});
