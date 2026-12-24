import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import * as creditsRoute from "@/app/api/account/credits/route";
import type { SessionResponse } from "@/lib/auth/api-paths";
import { ModelError, type ReadingEvent, type ReadingWriter } from "@/lib/contracts";
import type { CreditsResponse } from "@/lib/credits/rules";
import { buildFallbackReading } from "@/lib/platform/fallback-reading";
import type { RuntimeOverrides } from "@/lib/platform/runtime";
import { api, catInput, dogInput, events, fakeJpeg, resetRuntime } from "../helpers/api";
import { authApi, installAuthRuntime, type AuthHarness } from "../helpers/auth";

/** 走真实路由：谁在什么时候被扣、什么时候退、不够时停在哪一步。 */
afterEach(() => resetRuntime());

const install = (over: RuntimeOverrides = {}) => installAuthRuntime({ ...over, env: { AUTH_REQUIRE_LOGIN: "1", ...over.env } });
const headers = (cookie: string) => ({ cookie, host: "localhost" });
const errorOf = async (res: Response) => ((await res.json()) as { error: { code: string; message: string } }).error;
const getCredits = (cookie?: string) => creditsRoute.GET(new Request("http://localhost/api/account/credits", { headers: cookie ? { cookie } : {} }));
const credits = async (cookie: string) => (await (await getCredits(cookie)).json()) as CreditsResponse;
const flow = async (cookie: string) => (await credits(cookie)).entries.map((e) => [e.kind, e.delta]).reverse();
const session = async (cookie?: string) => (await (await authApi.session(cookie)).json()) as SessionResponse;

async function create(cookie: string) {
  const res = await api.create("cat", catInput(), headers(cookie));
  expect(res.status).toBe(200);
  return ((await res.json()) as { id: string }).id;
}
const read = (cookie: string, id: string, signal?: AbortSignal) => api.reading("cat", id, signal, headers(cookie));
/** 把余额扣到只剩 left 点 */
async function drain(h: AuthHarness, cookie: string, left: number) {
  const user = (await session(cookie)).user!;
  const have = h.rt.credits!.balance(user.id);
  h.rt.credits!.grant(user.id, { kind: "adjust", points: left - have, key: `drain:${left}` });
}
const writer = (write: ReadingWriter["write"]): ReadingWriter => ({ write });

describe("起盘前就有 15 点", () => {
  it("登录后会话里就带着余额；没登录时说开着、但没有余额", async () => {
    const h = install();
    expect((await session()).credits).toEqual({ balance: null, pending: false });
    const { cookie } = await h.signIn();
    expect((await session(cookie)).credits).toEqual({ balance: 15, pending: false });
  });

  it("起盘、识别照片、改特征都不扣，生成解读才扣 10 点", async () => {
    const h = install();
    const { cookie } = await h.signIn();
    const id = await create(cookie);
    expect((await api.photo("cat", id, fakeJpeg(), "image/jpeg", headers(cookie))).status).toBe(200);
    expect((await credits(cookie)).balance).toBe(15);
    const evs = await events(await read(cookie, id));
    expect(evs.at(-1)?.type).toBe("done");
    expect(await credits(cookie)).toMatchObject({ balance: 5, entries: [{ kind: "reading", delta: -10, balanceAfter: 5, petName: "雪团" }, { kind: "signup" }] });
  });

  it("老账号（开点数之前就注册的）第一次用时也补上；重启后余额还在", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mx-credits-"));
    const DATABASE_PATH = path.join(dir, "m.db");
    try {
      const before = install({ env: { DATABASE_PATH, CREDITS_ENABLED: "0" } });
      const { cookie } = await before.signIn();
      expect((await session(cookie)).credits).toBeNull();
      before.rt.close();

      const after = install({ env: { DATABASE_PATH } });
      expect((await session(cookie)).credits).toEqual({ balance: 15, pending: false });
      await events(await read(cookie, await create(cookie)));
      after.rt.close();

      const again = install({ env: { DATABASE_PATH } });
      expect((await session(cookie)).credits).toEqual({ balance: 5, pending: false });
      again.rt.close();
    } finally {
      resetRuntime();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("注销再用同一个号码登录：不再送", async () => {
    const h = install();
    const { cookie } = await h.signIn();
    expect((await credits(cookie)).balance).toBe(15);
    expect((await authApi.deleteAccount(cookie)).status).toBe(200);
    const again = await h.signIn();
    expect(await credits(again.cookie)).toEqual({ balance: 0, pending: false, entries: [] });
  });
});

describe("没拿到完整的 AI 解读就退", () => {
  const failing: [string, ReadingWriter["write"]][] = [
    [
      "模型报错，降级成简版",
      async function* (): AsyncGenerator<ReadingEvent> {
        throw new ModelError("http_error", "坏了");
      },
    ],
    [
      "写到一半断流，降级成简版",
      async function* (): AsyncGenerator<ReadingEvent> {
        yield { type: "delta", data: { sectionKey: "overview", text: "半截" } };
        throw new ModelError("stream_interrupted", "断了");
      },
    ],
    [
      "写作器自己降级",
      async function* (ctx): AsyncGenerator<ReadingEvent> {
        yield { type: "degraded", data: { reason: "critic", fallback: "rules" } };
        yield { type: "reading", data: buildFallbackReading(ctx, { generatedBy: "rules", degradedReason: "critic" }) };
      },
    ],
  ];
  it.each(failing)("%s：10 点退回，简版照给", async (_name, write) => {
    const h = install({ writer: writer(write) });
    const { cookie } = await h.signIn();
    const id = await create(cookie);
    let atReading = -1;
    for (const e of await events(await read(cookie, id))) if (e.type === "reading") atReading = (await credits(cookie)).balance;
    expect(atReading).toBe(15);
    expect(await flow(cookie)).toEqual([
      ["signup", 15],
      ["reading", -10],
      ["refund", 10],
    ]);
  });

  it("今日模型额度用完，只给简版：也退", async () => {
    const h = install({ budget: { tripped: () => true, record() {} } });
    const { cookie } = await h.signIn();
    const evs = await events(await read(cookie, await create(cookie)));
    expect(evs.find((e) => e.type === "degraded")).toMatchObject({ data: { reason: "budget" } });
    expect((await credits(cookie)).balance).toBe(15);
  });

  it("解读存不下来（服务端出错）：退，可以再来一次", async () => {
    const h = install();
    const { cookie } = await h.signIn();
    const id = await create(cookie);
    const complete = h.rt.store.complete;
    h.rt.store.complete = () => {
      throw new Error("磁盘满了");
    };
    expect((await events(await read(cookie, id))).at(-1)).toMatchObject({ type: "error" });
    expect((await credits(cookie)).balance).toBe(15);
    h.rt.store.complete = complete;
    expect((await events(await read(cookie, id))).at(-1)?.type).toBe("done");
    expect((await credits(cookie)).balance).toBe(5);
  });

  it("中途关掉页面：退，名额也放开", async () => {
    const h = install({
      writer: writer(async function* (): AsyncGenerator<ReadingEvent> {
        for (let i = 0; i < 200; i++) {
          yield { type: "delta", data: { sectionKey: "overview", text: "字" } };
          await new Promise((r) => setTimeout(r, 5));
        }
      }),
    });
    const { cookie } = await h.signIn();
    const reader = (await read(cookie, await create(cookie))).body!.getReader();
    await reader.read();
    await reader.read();
    expect(await credits(cookie)).toMatchObject({ balance: 5, pending: true });
    expect((await session(cookie)).credits).toEqual({ balance: 5, pending: true }); // 页面据此知道这不是定数
    await reader.cancel();
    await expect.poll(async () => (await credits(cookie)).balance).toBe(15);
  });

  describe("看完正文再断开：每个账号每天只退一次", () => {
    const TEXT = "字".repeat(60);
    /** 把整篇正文写完，再等一会儿才给最终版：断开的人有足够的时间在最后一步之前走掉 */
    const slowFinish = (finish: { now: boolean }) =>
      writer(async function* (ctx): AsyncGenerator<ReadingEvent> {
        for (let i = 0; i < TEXT.length; i += 10) yield { type: "delta", data: { sectionKey: "overview", text: TEXT.slice(i, i + 10) } };
        while (!finish.now && !ctx.signal?.aborted) await new Promise((r) => setTimeout(r, 5));
        yield { type: "reading", data: buildFallbackReading(ctx, { generatedBy: "llm", degradedReason: null }) };
      });
    /** 读到正文全部到手就断开，返回收到的正文 */
    async function readAndLeave(cookie: string, id: string) {
      const reader = (await read(cookie, id)).body!.getReader();
      let raw = "";
      const text = () => raw.split("\n").filter(Boolean).map((l) => JSON.parse(l) as { type: string; data: { text?: string } }).filter((e) => e.type === "delta").map((e) => e.data.text).join("");
      while (text().length < TEXT.length) raw += new TextDecoder().decode((await reader.read()).value);
      await reader.cancel();
      await expect.poll(async () => (await credits(cookie)).pending).toBe(false);
      return text();
    }

    it("反复看完就断开：只有第一次不花点数，点数用完就开不了新的", async () => {
      const h = install({ writer: slowFinish({ now: false }) });
      const { cookie } = await h.signIn();
      expect(await readAndLeave(cookie, await create(cookie))).toBe(TEXT);
      expect((await credits(cookie)).balance).toBe(15);
      expect(await readAndLeave(cookie, await create(cookie))).toBe(TEXT);
      expect((await credits(cookie)).balance).toBe(5);
      expect((await api.create("cat", catInput(), headers(cookie))).status).toBe(402);
      expect(await flow(cookie)).toEqual([
        ["signup", 15],
        ["reading", -10],
        ["refund", 10],
        ["reading", -10],
      ]);
    });

    it("没退的那次，同一份结果再点生成：不另扣，写完能存下来", async () => {
      const finish = { now: false };
      const h = install({ writer: slowFinish(finish) });
      const { cookie } = await h.signIn();
      await readAndLeave(cookie, await create(cookie));
      const id = await create(cookie);
      await readAndLeave(cookie, id);
      expect((await credits(cookie)).balance).toBe(5);
      finish.now = true;
      expect((await events(await read(cookie, id))).at(-1)?.type).toBe("done");
      expect((await credits(cookie)).balance).toBe(5);
      expect(((await (await api.get("cat", id)).json()) as { status: string }).status).toBe("ready");
    });

    it("还没看到正文就断开：不限次数，全退", async () => {
      const h = install({
        writer: writer(async function* (ctx): AsyncGenerator<ReadingEvent> {
          while (!ctx.signal?.aborted) await new Promise((r) => setTimeout(r, 5));
        }),
      });
      const { cookie } = await h.signIn();
      const id = await create(cookie);
      for (let i = 0; i < 3; i++) {
        const reader = (await read(cookie, id)).body!.getReader();
        await reader.read(); // lore
        await reader.cancel();
        await expect.poll(async () => (await credits(cookie)).balance).toBe(15);
      }
    });

    it("降级之后断开：给不出完整的 AI 解读，照样不限次数全退", async () => {
      const h = install({
        writer: writer(async function* (): AsyncGenerator<ReadingEvent> {
          yield { type: "delta", data: { sectionKey: "overview", text: "半截" } };
          yield { type: "degraded", data: { reason: "model_error", fallback: "rules" } };
          await new Promise((r) => setTimeout(r, 200));
        }),
      });
      const { cookie } = await h.signIn();
      const id = await create(cookie);
      for (let i = 0; i < 3; i++) {
        const reader = (await read(cookie, id)).body!.getReader();
        let raw = "";
        while (!raw.includes('"degraded"')) raw += new TextDecoder().decode((await reader.read()).value);
        await reader.cancel();
        await expect.poll(async () => (await credits(cookie)).pending).toBe(false);
        expect((await credits(cookie)).balance).toBe(15);
      }
    });

    it("连着不读、想拖到被当成崩溃退掉：到点就断，按看到正文断开算", async () => {
      const h = install({ writer: slowFinish({ now: false }), generationLockMs: 60 });
      const { cookie } = await h.signIn();
      await readAndLeave(cookie, await create(cookie)); // 今天的一次用掉
      const id = await create(cookie);
      const reader = (await read(cookie, id)).body!.getReader();
      for (let i = 0; i < 4; i++) await reader.read(); // 看到了几段正文，之后不读也不关
      await expect.poll(async () => (await credits(cookie)).pending).toBe(false);
      expect((await credits(cookie)).balance).toBe(5);
      h.clock.set("2026-12-10T04:30:00Z"); // 过了「陈旧」的时限，也没有东西可退
      h.rt.housekeep();
      expect((await credits(cookie)).balance).toBe(5);
    });
  });

  it.each([
    ["响应还没开始发就断了（Next 会丢下响应体，不读也不取消）", false],
    ["请求进来时已经断了", true],
  ])("%s：照样退，马上能再来", async (_name, before) => {
    const h = install({ env: { MAX_CONCURRENT_READINGS: "1" } });
    const { cookie } = await h.signIn();
    const id = await create(cookie);
    const ctl = new AbortController();
    if (before) ctl.abort();
    await read(cookie, id, ctl.signal); // 响应体没有人读
    ctl.abort();
    await expect.poll(async () => (await credits(cookie)).balance).toBe(15);
    expect((await events(await read(cookie, id))).at(-1)?.type).toBe("done"); // 锁和唯一的并发名额也都放开了
    expect((await credits(cookie)).balance).toBe(5);
  });

  it("结账那一步出错：不影响这次的解读，过后自动补上", async () => {
    const h = install({
      writer: writer(async function* (): AsyncGenerator<ReadingEvent> {
        throw new Error("x");
      }),
    });
    const { cookie } = await h.signIn();
    const id = await create(cookie);
    const settle = h.rt.credits!.settle;
    h.rt.credits!.settle = () => {
      throw new Error("库忙");
    };
    expect((await events(await read(cookie, id))).at(-1)?.type).toBe("done");
    h.rt.credits!.settle = settle;
    expect(h.logs.join("\n")).toContain("credits.settle_failed");
    expect((await credits(cookie)).balance).toBe(5);
    h.clock.set("2026-12-10T04:10:00Z");
    h.rt.housekeep();
    expect((await credits(cookie)).balance).toBe(15);
  });
});

describe("不重复扣", () => {
  it("写好的解读再打开不收；正在写时再点一次是 409，也不收", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const h = install({
      writer: writer(async function* (ctx): AsyncGenerator<ReadingEvent> {
        await gate;
        yield { type: "reading", data: buildFallbackReading(ctx, { generatedBy: "llm", degradedReason: null }) };
      }),
    });
    const { cookie } = await h.signIn();
    const id = await create(cookie);
    const first = events(await read(cookie, id));
    const second = await read(cookie, id);
    expect(second.status).toBe(409);
    expect((await credits(cookie)).balance).toBe(5);
    release();
    await first;
    expect((await events(await read(cookie, id))).map((e) => e.type)).toEqual(["lore", "reading", "done"]);
    expect(await flow(cookie)).toEqual([
      ["signup", 15],
      ["reading", -10],
    ]);
  });

  it("15 点同时生成两份：只成一份，另一份 402", async () => {
    const h = install();
    const { cookie } = await h.signIn();
    const [a, b] = [await create(cookie), await create(cookie)];
    const res = await Promise.all([read(cookie, a), read(cookie, b)]);
    expect(res.map((r) => r.status).sort()).toEqual([200, 402]);
    await events(res.find((r) => r.status === 200)!);
    expect((await credits(cookie)).balance).toBe(5);
  });
});

describe("点数不够", () => {
  it("起盘时说清要多少、还有多少，什么也不建，也不占当天的次数；起过盘的照样能传照片，到生成解读再看", async () => {
    const h = install({ env: { RATE_DAILY_CREATE: "1", RATE_DAILY_READING: "1" } });
    const { cookie } = await h.signIn();
    await drain(h, cookie, 9);
    const res = await api.create("cat", catInput(), headers(cookie));
    expect(res.status).toBe(402);
    expect(await errorOf(res)).toEqual({ code: "insufficient_credits", message: "解读一次用 10 点，现在还有 9 点。" });
    expect(((await (await authApi.readings(cookie)).json()) as { items: unknown[] }).items).toEqual([]);

    await drain(h, cookie, 10);
    const id = await create(cookie); // 当天只许起一次盘：刚才被拦的那次没算进去
    await drain(h, cookie, 0);
    expect((await read(cookie, id)).status).toBe(402);
    expect((await api.photo("cat", id, fakeJpeg(), "image/jpeg", headers(cookie))).status).toBe(200);
    await drain(h, cookie, 11);
    expect((await events(await read(cookie, id))).at(-1)?.type).toBe("done");
    expect((await credits(cookie)).balance).toBe(1);
  });

  it("改特征、看结果不受影响", async () => {
    const h = install();
    const { cookie } = await h.signIn();
    const id = await create(cookie);
    await drain(h, cookie, 0);
    expect((await api.features("cat", id, { features: [{ feature: "眼色", value: "金" }] })).status).toBe(200);
    expect((await api.get("cat", id)).status).toBe(200);
  });

  it("点数跟着账号走，与物种无关：别的物种花的是同一份", async () => {
    const h = install();
    const { cookie } = await h.signIn();
    await drain(h, cookie, 0);
    expect((await api.create("fixture-dog", dogInput(), headers(cookie))).status).toBe(402);
  });
});

describe("GET /api/account/credits", () => {
  it("没登录 401；没开点数 404", async () => {
    install();
    expect((await getCredits()).status).toBe(401);
    resetRuntime();
    const h = install({ env: { CREDITS_ENABLED: "0" } });
    const { cookie } = await h.signIn();
    expect((await getCredits(cookie)).status).toBe(404);
  });

  it("只看得到自己的", async () => {
    const h = install();
    const a = await h.signIn("13800138000");
    const b = await h.signIn("13900139000");
    await events(await read(a.cookie, await create(a.cookie)));
    expect((await credits(b.cookie)).entries.map((e) => e.kind)).toEqual(["signup"]);
  });
});

describe("不收点数的情形：一切照旧", () => {
  it.each([
    ["CREDITS_ENABLED=0", { CREDITS_ENABLED: "0" }],
    ["起盘不要求登录", { AUTH_REQUIRE_LOGIN: "0" }],
  ])("%s", async (_name, env) => {
    const h = install({ env });
    expect(h.rt.credits).toBeNull();
    const { cookie } = await h.signIn();
    expect((await session(cookie)).credits).toBeNull();
    for (let i = 0; i < 3; i++) expect((await events(await read(cookie, await create(cookie)))).at(-1)?.type).toBe("done");
  });
});
