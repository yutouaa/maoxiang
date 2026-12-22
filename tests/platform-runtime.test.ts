import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkEventSequence, fixedClock } from "@/lib/contracts";
import { createLogger } from "@/lib/platform/log";
import { createRuntime, setRuntime } from "@/lib/platform/runtime";
import { api, catInput, createOk, events, installRuntime, resetRuntime } from "./helpers/api";

const dirs: string[] = [];
afterEach(() => {
  resetRuntime();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("限流经路由生效", () => {
  it("每日创建上限：超了 429，Retry-After 是到次日零点的秒数（上海 12:00 → 43200）", async () => {
    installRuntime({ env: { RATE_DAILY_CREATE: "2" } });
    expect((await api.create("cat", catInput())).status).toBe(200);
    expect((await api.create("cat", catInput())).status).toBe(200);
    const res = await api.create("cat", catInput());
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("43200");
    expect((await res.json()).error.code).toBe("rate_limited");
    // 不同的请求方（不同 IP）互不影响
    expect((await api.create("cat", catInput(), { "x-forwarded-for": "203.0.113.9" })).status).toBe(200);
  });

  it("解读并发上限：占满时第二个请求 429，结束后恢复", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    installRuntime({
      env: { MAX_CONCURRENT_READINGS: "1" },
      writer: {
        async *write() {
          await gate;
        },
      },
    });
    const a = await createOk("cat", catInput());
    const b = await createOk("cat", catInput());
    const first = await api.reading("cat", a.id);
    const pending = events(first);
    const second = await api.reading("cat", b.id);
    expect(second.status).toBe(429);
    expect(second.headers.get("retry-after")).toBe("5");
    release();
    await pending;
    expect((await api.reading("cat", b.id)).status).toBe(200);
  });
});

describe("预算熔断经路由生效", () => {
  it("用量到预算后，新的解读走规则版（budget），次日恢复", async () => {
    const h = installRuntime({ env: { DAILY_TOKEN_BUDGET: "1000" } });
    const a = await createOk("cat", catInput());
    h.rt.budget.record(1000, h.clock.now());
    const evs = await events(await api.reading("cat", a.id));
    expect(checkEventSequence(evs)).toEqual([]);
    expect(evs.find((e) => e.type === "degraded")).toEqual({ type: "degraded", data: { reason: "budget", fallback: "rules" } });

    h.clock.set("2026-12-10T16:00:01Z"); // 上海次日
    const b = await createOk("cat", catInput());
    const next = await events(await api.reading("cat", b.id));
    expect(next.some((e) => e.type === "degraded")).toBe(false);
  });
});

describe("生产环境缺关键配置", () => {
  const WARNINGS = ["model.mock_implicit", "auth.secret_in_db", "site.url_missing"];
  const warned = (env: Record<string, string>) => {
    const logs = installRuntime({ env }).logs.join("\n");
    resetRuntime();
    return WARNINGS.filter((w) => logs.includes(w));
  };

  it("只提醒不拒绝启动；开发环境不提醒", () => {
    expect(warned({ NODE_ENV: "production", MODEL_MODE: "" })).toEqual(WARNINGS);
    expect(warned({ NODE_ENV: "development", MODEL_MODE: "" })).toEqual([]);
  });

  it("配齐了就不提醒；明确写 MODEL_MODE=mock 不算没配", () => {
    expect(warned({ NODE_ENV: "production", AUTH_SECRET: "s".repeat(32), SITE_URL: "https://maoxiang.example" })).toEqual([]);
  });
});

describe("落库与清理", () => {
  it("默认存进 SQLite 文件：重启进程（重建运行时）后记录还在，删除令牌仍有效", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mx-rt-"));
    dirs.push(dir);
    const env = { AUTH_REQUIRE_LOGIN: "0", MODEL_MODE: "mock", DATABASE_PATH: path.join(dir, "data", "m.db"), RATE_DAILY_CREATE: "0", DAILY_TOKEN_BUDGET: "0" };
    const make = () => createRuntime({ env, clock: fixedClock("2026-12-10T04:00:00Z"), housekeeping: false, log: createLogger({ sink: () => {} }) });

    const rt1 = make();
    setRuntime(rt1);
    const created = await createOk("cat", catInput());
    await events(await api.reading("cat", created.id));
    rt1.close();

    const rt2 = make();
    setRuntime(rt2);
    const rec = await (await api.get("cat", created.id)).json();
    expect(rec.status).toBe("ready");
    expect(rec.reading.sections).toHaveLength(4);
    expect((await api.del("cat", created.id, created.deleteToken)).status).toBe(204);
    expect((await api.get("cat", created.id)).status).toBe(404);
    rt2.close();
  });

  it("留存清理：housekeep 清掉过期记录并记日志", async () => {
    const h = installRuntime({ env: { RETENTION_DAYS: "1" } });
    const { id } = await createOk("cat", catInput());
    expect(h.rt.housekeep()).toBe(0);
    h.clock.set("2026-12-11T04:00:01Z");
    expect(h.rt.housekeep()).toBe(1);
    expect(h.logs.join("\n")).toContain("housekeeping.purged");
    expect((await api.get("cat", id)).status).toBe(404);
  });

  it("启动钩子 register：配置合法就装配好单例，不合法就直接失败且只写变量名", async () => {
    const { register } = await import("@/instrumentation");
    const saved = { ...process.env };
    try {
      Object.assign(process.env, { NEXT_RUNTIME: "nodejs", MODEL_MODE: "mock", DATABASE_PATH: ":memory:", AUTH_REQUIRE_LOGIN: "0" });
      resetRuntime();
      await register();
      expect((await api.create("cat", catInput())).status).toBe(200); // 单例已就绪

      resetRuntime();
      Object.assign(process.env, { MODEL_MODE: "live", LLM_BASE_URL: "", LLM_MODEL: "" });
      await expect(register()).rejects.toThrow(/LLM_BASE_URL/);
    } finally {
      process.env = saved;
    }
  });

  it("配置不合法时路由给出统一错误而不是裸 500（走 handle 外壳）", async () => {
    resetRuntime();
    const bad = { ...process.env, RETENTION_DAYS: "0", DATABASE_PATH: ":memory:" };
    const saved = { ...process.env };
    Object.assign(process.env, bad);
    try {
      const res = await api.create("cat", catInput());
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body.error.code).toBe("internal");
      expect(JSON.stringify(body)).not.toContain("RETENTION_DAYS"); // 对外不泄露配置细节
    } finally {
      process.env = saved;
    }
  });
});
