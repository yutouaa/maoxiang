// 合盘出图接口：校验、取记录、拼版面内容。不起服务。
import { describe, expect, test, vi } from "vitest";
import { createChartEngine } from "@/lib/chart";
import { ContractError, type ReadingRecord } from "@/lib/contracts";
import type { HepanModel } from "@/lib/card/hepan";
import { MAX_RENDER_QUEUE, Semaphore, WindowLimiter } from "@/lib/card/limit";
import { handleHepanRequest, hepanLimits, type HepanDeps } from "@/lib/hepan/handler";
import { loadHepan } from "@/lib/hepan/load";

const clock = { now: () => new Date("2026-12-23T04:00:00Z") };
const engine = createChartEngine();
const PETS: Record<string, [string, number, number, number]> = {
  "pet-a": ["团子", 2020, 3, 4],
  "pet-b": ["年糕", 2021, 7, 19],
  "pet-c": ["名字很长很长很长很长的", 2019, 11, 2],
};

function record(species: string, id: string): ReadingRecord {
  const pet = PETS[id];
  if (!pet) throw new ContractError("not_found", "没有这条记录");
  const [name, year, month, day] = pet;
  const chart = engine.computeChart({ species, name, sex: "female", birth: { mode: "exact", year, month, day } } as never, clock);
  return { id, species, input: { name }, chart } as unknown as ReadingRecord;
}

const data = loadHepan("cat")!;

function setup(extra: Partial<HepanDeps> = {}) {
  const models: HepanModel[] = [];
  const deps: HepanDeps = {
    ...hepanLimits(),
    loadHepan,
    getRecord: record,
    now: clock.now,
    env: {},
    render: vi.fn(async (model: HepanModel) => {
      models.push(model);
      return { png: Buffer.from("png"), overflows: [] };
    }),
    ...extra,
  };
  const post = (body: unknown, species = "cat", headers: Record<string, string> = { "content-type": "application/json", host: "example.test" }) =>
    handleHepanRequest(new Request("http://example.test/api", { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) }), species, deps);
  return { post, models };
}

const pair = { mode: "pair", pets: [{ id: "pet-a" }, { id: "pet-b" }] };

describe("合盘出图接口", () => {
  test("两只合盘：名字和盘面取自记录", async () => {
    const { post, models } = setup();
    const res = await post(pair);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const model = models[0];
    expect(model.kind).toBe("pair");
    if (model.kind !== "pair") return;
    expect(model.names).toEqual(["团子", "年糕"]);
    expect(model.url).toMatch(/\/cat\/hepan$/);
    expect(model.dateText).toBe("二〇二六年十二月二十三日");
    // 没做过测试就没有「相处」这一格
    expect(model.cells.map((c) => c.label)).toEqual([data.copy.yieldLabel]);
  });

  test("两只都带社交结果时多一格相处", async () => {
    const { post, models } = setup();
    await post({ mode: "pair", pets: [{ id: "pet-a", socialSide: 0 }, { id: "pet-b", socialSide: 1 }] });
    const model = models[0];
    expect(model.kind === "pair" && model.cells[1]).toEqual({ label: data.copy.socialLabel, value: data.social.mixed });
  });

  test("座次图：按得分排，当家的单独摆", async () => {
    const { post, models } = setup();
    const res = await post({ mode: "seats", pets: [{ id: "pet-a", answers: [1, 1, 1] }, { id: "pet-b", answers: [0, 0, 0] }, { id: "pet-c", answers: [0, 1, 1] }] });
    expect(res.status).toBe(200);
    const model = models[0];
    expect(model.kind).toBe("seats");
    if (model.kind !== "seats") return;
    expect(model.top).toEqual({ name: "年糕", title: data.seats.titles.first });
    expect(model.others.map((o) => o.title)).toEqual([data.seats.titles.middle[0], data.seats.titles.last]);
  });

  test.each([
    ["不是 JSON", "{"],
    ["没有模式", { pets: pair.pets }],
    ["合盘不是两只", { mode: "pair", pets: [{ id: "pet-a" }] }],
    ["同一只挑两次", { mode: "pair", pets: [{ id: "pet-a" }, { id: "pet-a" }] }],
    ["编号不像编号", { mode: "pair", pets: [{ id: "../x" }, { id: "pet-b" }] }],
    ["社交结果乱填", { mode: "pair", pets: [{ id: "pet-a", socialSide: 2 }, { id: "pet-b" }] }],
    ["座次题没答完", { mode: "seats", pets: [{ id: "pet-a", answers: [0] }, { id: "pet-b", answers: [0, 0, 0] }] }],
  ])("拒绝：%s", async (_, body) => {
    const { post, models } = setup();
    expect((await post(body)).status).toBe(400);
    expect(models).toHaveLength(0);
  });

  test("记录不在了返回 404 和中文说明", async () => {
    const { post } = setup();
    const res = await post({ mode: "pair", pets: [{ id: "pet-a" }, { id: "gone" }] });
    expect(res.status).toBe(404);
    expect((await res.json()).error.message).toBe(data.copy.missing);
  });

  test("没有这项玩法的种类返回 404", async () => {
    expect((await setup().post(pair, "nothing")).status).toBe(404);
  });

  test("渲染排队有界：等名额的已有一队就回 503 + Retry-After，不再排，也不占限流额度", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const limiter = new WindowLimiter(1000, 60_000);
    const take = vi.spyOn(limiter, "take");
    const semaphore = new Semaphore(1);
    const { post } = setup({ limiter, semaphore, render: vi.fn(async () => (await gate, { png: Buffer.from("png"), overflows: [] })) });
    const accepted = Array.from({ length: MAX_RENDER_QUEUE + 1 }, () => post(pair));
    await vi.waitFor(() => expect(semaphore.waiting).toBe(MAX_RENDER_QUEUE));
    const refused = await post(pair);
    expect(refused.status).toBe(503);
    expect(refused.headers.get("retry-after")).toBeTruthy();
    expect((await refused.json()).error.message).toContain("请稍后再试");
    expect(take).toHaveBeenCalledTimes(MAX_RENDER_QUEUE + 1);
    release();
    expect((await Promise.all(accepted)).map((r) => r.status)).toEqual(Array(MAX_RENDER_QUEUE + 1).fill(200));
  });

  test("客户端断开：排队时断开的不出图；一来就断开的连限流额度都不扣", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const limiter = new WindowLimiter(1000, 60_000);
    const take = vi.spyOn(limiter, "take");
    const semaphore = new Semaphore(1);
    const render = vi.fn(async () => (await gate, { png: Buffer.from("png"), overflows: [] }));
    const send = (ctl: AbortController) =>
      handleHepanRequest(
        new Request("http://example.test/api", { method: "POST", headers: { "content-type": "application/json", host: "example.test" }, body: JSON.stringify(pair), signal: ctl.signal }),
        "cat",
        { loadHepan, getRecord: record, now: clock.now, env: {}, limiter, semaphore, render },
      );
    const first = send(new AbortController());
    await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(1));
    const ctl = new AbortController();
    const queued = send(ctl);
    await vi.waitFor(() => expect(semaphore.waiting).toBe(1));
    ctl.abort();
    release();
    expect((await first).status).toBe(200);
    expect((await queued).status).toBe(499);
    expect(render).toHaveBeenCalledTimes(1);

    const gone = new AbortController();
    gone.abort();
    const takes = take.mock.calls.length;
    expect((await send(gone)).status).toBe(499);
    expect(take.mock.calls.length).toBe(takes);
    expect(render).toHaveBeenCalledTimes(1);
  });

  test("限流", async () => {
    const { post } = setup();
    for (let i = 0; i < 20; i++) expect((await post(pair)).status).toBe(200);
    expect((await post(pair)).status).toBe(429);
  });

  test("真实出图：两种版面都不溢出", async () => {
    const overflows: unknown[] = [];
    const { renderHepan } = await import("@/lib/card/hepan");
    const { post } = setup({
      render: async (model) => {
        const out = await renderHepan(model);
        overflows.push(...out.overflows);
        return out;
      },
    });
    for (const body of [
      { mode: "pair", pets: [{ id: "pet-a", socialSide: 0 }, { id: "pet-c", socialSide: 1 }] },
      { mode: "seats", pets: ["pet-c", "pet-a", "pet-b"].map((id) => ({ id, answers: [0, 0, 0] })) },
    ]) {
      const res = await post(body);
      expect(res.status).toBe(200);
      expect(Buffer.from(await res.arrayBuffer()).subarray(1, 4).toString()).toBe("PNG");
    }
    expect(overflows).toEqual([]);
  }, 60_000);
});
