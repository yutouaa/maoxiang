/**
 * 验收：npm run acceptance
 *
 * 不需要密钥：用当前装配的模块（mock 或已合并的真实模块）把整条链路与故障矩阵跑一遍，输出一张表，
 * 同时写到 .data/acceptance-report.md；任何一项不过，退出码为 1。
 * 加 --live 时，还会读 .env.local 对真实模型做冒烟（等价于 npm run smoke:model）。
 *
 * 检查项：
 * 1. 整条链路（猫的三种生日模式 + 狗桩）：创建、照片、手改特征、解读流、取记录、重放、删除；事件流合文法、引文不变式成立；
 * 2. 故障矩阵：模型 500、超时、JSON 非法、审核（critic）失败、限流、预算超、看图故障、客户端取消，都得到可展示的结果，没有 5xx；
 * 3. 性能：排盘加编排（创建接口）p95 < 300 ms。
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

process.env.SPECIES_INCLUDE_FIXTURES = "1";
const root = path.resolve(import.meta.dirname, "..");
const envFile = path.join(root, ".env.local");
// 验收默认不连真模型：先把 live 相关变量清掉，除非明确要求 --live
const live = process.argv.includes("--live");
if (!live) for (const k of ["MODEL_MODE", "LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL", "VISION_BASE_URL", "VISION_API_KEY", "VISION_MODEL"]) delete process.env[k];
else if (existsSync(envFile)) process.loadEnvFile(envFile);

const { checkEventSequence, checkReadingInvariants, ModelError, readingRecordSchema } = await import("../lib/contracts");
type StreamEvent = import("../lib/contracts").StreamEvent;
const { buildFallbackReading } = await import("../lib/platform/fallback-reading");
const { createMockReadingWriter } = await import("../lib/platform/mocks/writer");
const { api, catInput, createOk, dogInput, events, fakeJpeg, installRuntime, resetRuntime } = await import("../tests/helpers/api");

interface Row {
  group: string;
  name: string;
  ok: boolean;
  detail: string;
}
const rows: Row[] = [];
const record = (group: string, name: string, ok: boolean, detail = "") => rows.push({ group, name, ok, detail });

async function check(group: string, name: string, fn: () => Promise<string | void>) {
  try {
    const detail = await fn();
    record(group, name, true, detail ?? "");
  } catch (e) {
    record(group, name, false, e instanceof Error ? e.message : String(e));
  } finally {
    resetRuntime();
  }
}

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message);
}

const readingOf = (evs: StreamEvent[]) => (evs.find((e) => e.type === "reading") as Extract<StreamEvent, { type: "reading" }> | undefined)?.data;

// ------------------------------------------------------------------ 1. 整条链路
const BIRTHS: [string, Record<string, unknown>][] = [
  ["猫 精确生日", {}],
  ["猫 只知年月", { birth: { mode: "year_month", year: 2023, month: 3, adoption: { year: 2023, month: 5, day: 20 } } }],
  ["猫 到家日", { birth: { mode: "adoption", year: 2024, month: 2, day: 4 } }],
];
const FLOWS: [string, string, (o: Record<string, unknown>) => Record<string, unknown>, Record<string, unknown>][] = [
  ...BIRTHS.map(([n, o]) => [n, "cat", catInput, o] as [string, string, (o: Record<string, unknown>) => Record<string, unknown>, Record<string, unknown>]),
  ["狗桩 精确生日", "fixture-dog", dogInput, {}],
];
for (const [name, species, make, over] of FLOWS) {
  await check("整条链路", name, async () => {
    installRuntime();
    const c = await createOk(species, make(over));
    const photo = await api.photo(species, c.id, fakeJpeg());
    assert(photo.status === 200, `照片接口 ${photo.status}`);
    const features = (await photo.json()) as { features: { feature: string; value: string }[] };
    const pick = features.features[0];
    if (pick) assert((await api.features(species, c.id, { features: [{ feature: pick.feature, value: pick.value }] })).status === 200, "手改特征失败");
    const evs = await events(await api.reading(species, c.id));
    const problems = checkEventSequence(evs);
    assert(problems.length === 0, `事件流不合文法：${problems[0]}`);
    const reading = readingOf(evs);
    assert(reading, "没有 reading 事件");
    const inv = checkReadingInvariants(reading);
    assert(inv.length === 0, `引文不变式：${inv[0]}`);
    const rec = readingRecordSchema.parse(await (await api.get(species, c.id)).json());
    assert(rec.status === "ready", "记录没有变成 ready");
    assert(!JSON.stringify(rec).includes("\"birth\":"), "记录里出现了生日字段");
    const replay = await events(await api.reading(species, c.id));
    assert(replay.map((e) => e.type).join() === "lore,reading,done", "重放的事件不对");
    assert((await api.del(species, c.id, c.deleteToken)).status === 204, "删除失败");
    assert((await api.get(species, c.id)).status === 404, "删除后仍可读");
    return `${reading.generatedBy}，${reading.citations.length} 条引文`;
  });
}

// ------------------------------------------------------------------ 2. 故障矩阵
type Writer = import("../lib/contracts").ReadingWriter;
const faultWriters: [string, string, Writer][] = [
  ["模型 500（写作器抛异常）", "model_error", { write: () => (async function* () { throw new ModelError("http_error", "500", 500); })() }],
  ["模型超时", "timeout", { write: () => (async function* () { throw new ModelError("timeout", "超时"); })() }],
  ["流中途断开", "model_error", { write: () => (async function* () { yield { type: "delta" as const, data: { sectionKey: "overview" as const, text: "半" } }; throw new ModelError("stream_interrupted", "断"); })() }],
  ["JSON 非法（什么都没产出）", "model_error", { write: () => (async function* () {})() }],
  [
    "审核（critic）没拦住：引文被改",
    "critic",
    {
      async *write(ctx) {
        const r = buildFallbackReading(ctx, { generatedBy: "llm", degradedReason: null });
        r.sections[1].blocks[0].text = "「被篡改的引文」";
        yield { type: "reading", data: r };
      },
    },
  ],
];
for (const [name, reason, writer] of faultWriters) {
  await check("故障矩阵", name, async () => {
    installRuntime({ writer });
    const c = await createOk("cat", catInput());
    await api.features("cat", c.id, { features: [{ feature: "眼色", value: "金" }] });
    const res = await api.reading("cat", c.id);
    assert(res.status === 200, `状态码 ${res.status}`);
    const evs = await events(res);
    assert(checkEventSequence(evs).length === 0, "事件流不合文法");
    const reading = readingOf(evs);
    assert(reading?.generatedBy === "rules" && reading.degradedReason === reason, `降级原因应为 ${reason}，实际 ${reading?.degradedReason}`);
    assert(reading.citations.length > 0 && checkReadingInvariants(reading).length === 0, "降级版缺条文或引文不变式不成立");
    return `degraded=${reason}`;
  });
}

await check("故障矩阵", "每日预算用尽", async () => {
  const h = installRuntime({ env: { DAILY_TOKEN_BUDGET: "100" } });
  const c = await createOk("cat", catInput());
  h.rt.budget.record(100, h.clock.now());
  const evs = await events(await api.reading("cat", c.id));
  assert(readingOf(evs)?.degradedReason === "budget", "应走 budget 降级");
  assert(checkEventSequence(evs).length === 0, "事件流不合文法");
});

await check("故障矩阵", "看图适配器异常（失败即关闭）", async () => {
  installRuntime({ vision: { analyze: async () => { throw new Error("看图炸了"); } } });
  const c = await createOk("cat", catInput());
  const res = await api.photo("cat", c.id, fakeJpeg());
  assert(res.status === 200, `状态码 ${res.status}`);
  const f = (await res.json()) as { status: string; quality: { reasons: string[] } };
  assert(f.status === "rejected" && f.quality.reasons.includes("check_unavailable"), "应为 rejected 加 check_unavailable");
});

await check("故障矩阵", "限流：返回 429 与 Retry-After，不是 5xx", async () => {
  installRuntime({ env: { RATE_DAILY_CREATE: "1" } });
  await createOk("cat", catInput());
  const res = await api.create("cat", catInput());
  assert(res.status === 429 && Number(res.headers.get("retry-after")) > 0, `状态码 ${res.status}`);
});

await check("故障矩阵", "客户端取消：锁释放，可重新生成", async () => {
  let slow = true;
  const inner = createMockReadingWriter();
  installRuntime({
    writer: {
      async *write(ctx) {
        if (!slow) return yield* inner.write(ctx);
        for (;;) {
          yield { type: "delta", data: { sectionKey: "overview", text: "字" } };
          await new Promise((r) => setTimeout(r, 5));
        }
      },
    },
  });
  const c = await createOk("cat", catInput());
  const reader = (await api.reading("cat", c.id)).body!.getReader();
  await reader.read();
  await reader.read();
  await reader.cancel();
  await new Promise((r) => setTimeout(r, 30));
  slow = false;
  const again = await api.reading("cat", c.id);
  assert(again.status === 200, `重新生成状态码 ${again.status}`);
  assert(checkEventSequence(await events(again)).length === 0, "重新生成的事件流不合文法");
});

// ------------------------------------------------------------------ 3. 性能
await check("性能", "创建（排盘 + 编排）p95 < 300 ms", async () => {
  installRuntime();
  const times: number[] = [];
  for (let i = 0; i < 200; i++) {
    const day = 1 + (i % 28);
    const month = 1 + (i % 12);
    const t0 = performance.now();
    const res = await api.create("cat", catInput({ birth: { mode: "exact", year: 2015 + (i % 10), month, day } }));
    times.push(performance.now() - t0);
    assert(res.status === 200, `第 ${i + 1} 次创建状态码 ${res.status}`);
  }
  times.sort((a, b) => a - b);
  const q = (p: number) => times[Math.min(times.length - 1, Math.floor(times.length * p))];
  const detail = `p50 ${q(0.5).toFixed(1)} ms，p95 ${q(0.95).toFixed(1)} ms，p99 ${q(0.99).toFixed(1)} ms`;
  assert(q(0.95) < 300, `p95 超标：${detail}`);
  return detail;
});

// ------------------------------------------------------------------ 4. 真模型（可选）
if (live) {
  const r = spawnSync(process.execPath, ["--import", "tsx", path.join(root, "scripts", "model-smoke.ts")], { encoding: "utf8", cwd: root });
  const last = r.stdout.trim().split("\n").at(-1) ?? "";
  record("真模型", "文本、JSON、流式、看图冒烟", r.status === 0, last);
}

// ------------------------------------------------------------------ 报告
const failed = rows.filter((r) => !r.ok);
const lines = [
  "# 验收报告",
  "",
  `生成时间：${new Date().toISOString()}　模式：${live ? "含真模型" : "不连真模型"}`,
  "",
  "| 分组 | 项目 | 结果 | 说明 |",
  "|---|---|---|---|",
  ...rows.map((r) => `| ${r.group} | ${r.name} | ${r.ok ? "通过" : "失败"} | ${r.detail.replaceAll("|", "／")} |`),
  "",
  `共 ${rows.length} 项，失败 ${failed.length} 项。`,
];
const report = lines.join("\n") + "\n";
mkdirSync(path.join(root, ".data"), { recursive: true });
writeFileSync(path.join(root, ".data", "acceptance-report.md"), report, "utf8");
process.stdout.write(report);
process.exit(failed.length === 0 ? 0 : 1);
