/**
 * 特征抽取评测：用真实的 lib/vision（createVisionAdapter）与 .env.local 里的真模型，对 A 组（真猫）跑「质检加抽取」。
 * 统计：status 分布、越界值丢弃率、各特征「看不清」比例与取值分布、置信度、延迟、重复运行的一致率。
 * 可选 --method b：方案 B（两步：先看图用文字描述，再由文本调用按同一枚举归一），用来和方案 A（一次调用）对比。
 *
 * 运行：npx tsx scripts/vision/eval-extract.ts [--method a|b] [--limit N] [--repeats N] [--concurrency N]
 *        [--json-mode object|schema|prompt] [--roles A] [--ids-from 文件] [--out 文件]
 * --ids-from 指向 fixtures/vision/self-labels.json 一类带 rows[].id 的文件时，只跑这些图（忽略 --roles），用来重跑自标的 24 张，再用 compare-self-labels.mjs 对照。
 * 开发容器里 Node 的 fetch 不读 HTTPS_PROXY，需要加 NODE_USE_ENV_PROXY=1；Windows 本机不需要。
 *
 * 注意：没有参照标签，这里报的是「输出合法率、稳定性、两种方案互相一致率」，不是准确率。
 * 只打印汇总，不打印密钥；图片从 .cache/vision-set/images 读，不落盘、不进日志。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fixedClock, type ModelAdapter, type ModelRequest } from "../../lib/contracts";
import { loadModelConfig } from "../../lib/platform/config";
import { createModelAdapters } from "../../lib/platform/model";
import { getSpeciesPack } from "../../lib/species";
import { buildExtractPrompt, buildExtractSpec, createVisionAdapter, interpretExtraction, loadVisionFile, type JsonMode } from "../../lib/vision";
import { extractJsonSchema } from "../../lib/vision/extract";
import { safeJson } from "../../lib/vision/json";

const root = path.resolve(import.meta.dirname, "..", "..");
const envFile = path.join(root, ".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const species = arg("species") ?? "cat";
const method = (arg("method") ?? "a").toLowerCase();
const roles = new Set((arg("roles") ?? "A").split(",").map((s) => s.trim().toUpperCase()));
const limit = arg("limit") ? Number(arg("limit")) : Infinity;
const repeats = Math.max(1, Number(arg("repeats") ?? 1));
const concurrency = Math.max(1, Number(arg("concurrency") ?? 6));
const jsonMode = (arg("json-mode") ?? process.env.VISION_JSON_MODE ?? "schema") as JsonMode;
const outFile = arg("out");
const idsFrom = arg("ids-from");
const idFilter = idsFrom ? new Set((JSON.parse(readFileSync(path.resolve(idsFrom), "utf8")).rows as { id: string }[]).map((r) => r.id)) : null;

const config = loadModelConfig({ ...process.env, MODEL_MODE: "live" });
const { vision: model } = createModelAdapters(config);
const pack = getSpeciesPack(species);
const visionFile = loadVisionFile(pack)!;
const spec = buildExtractSpec(pack, visionFile.extract!)!;
const clock = fixedClock("2026-12-10T00:00:00+08:00");

interface Row {
  id: string;
  role: string;
}
const manifest = readFileSync(path.join(root, "fixtures", "vision", "manifest.jsonl"), "utf8")
  .split(/\r?\n/)
  .filter(Boolean)
  .map((l) => JSON.parse(l) as Row);
const perRole: Record<string, number> = {};
const items = manifest.filter((r) => {
  if (idFilter ? !idFilter.has(r.id) : !roles.has(r.role)) return false;
  if (!existsSync(path.join(root, ".cache", "vision-set", "images", `${r.id}.jpg`))) return false;
  perRole[r.role] = (perRole[r.role] ?? 0) + 1;
  return perRole[r.role] <= limit;
});

interface Call {
  purpose: string;
  text: string;
  ms: number;
  promptTokens: number;
  completionTokens: number;
}
interface Rec {
  id: string;
  repeat: number;
  status: string;
  frontal: boolean | null;
  totalMs: number;
  extractMs: number | null;
  items: { feature: string; value: string; confidence: number }[];
  unseen: string[];
  dropped: { feature: string; value: string; reason: string }[];
  rawValues: number;
  promptTokens: number | null;
  completionTokens: number | null;
  calls: number;
}

/** 方案 B 的描述提示词：只描述看到的，不下结论。 */
function describeSystem(): string {
  const names = spec.fields.map((f) => f.feature).join("、");
  return [
    `你是${pack.name}照片的观察员。用中文把画面里最主要的那只${pack.name}逐项描述清楚，只写看得见的内容，看不到的部位写「看不见」，不要推测。`,
    `描述涵盖这些方面：${names}。每项一句话，写出具体颜色、形状、大小。`,
  ].join("\n");
}

function recordingModel(calls: Call[]): ModelAdapter {
  return {
    ...model,
    async complete(req: ModelRequest) {
      const t0 = Date.now();
      const r = await model.complete(req);
      calls.push({ purpose: req.purpose, text: r.text, ms: Date.now() - t0, promptTokens: r.usage?.promptTokens ?? 0, completionTokens: r.usage?.completionTokens ?? 0 });
      return r;
    },
  } as ModelAdapter;
}

async function runA(bytes: Uint8Array, calls: Call[]) {
  const adapter = createVisionAdapter({ model: recordingModel(calls), clock, jsonMode });
  const t0 = Date.now();
  const f = await adapter.analyze(species, { bytes, mimeType: "image/jpeg" });
  return { status: f.status, frontal: f.quality?.frontal ?? null, totalMs: Date.now() - t0, items: f.features };
}

/** 方案 B：质检仍走正式的 inspect（同一个 createVisionAdapter 无法拆开，所以这里只量抽取两步，质检另算）。 */
async function runB(bytes: Uint8Array, calls: Call[]) {
  const rec = recordingModel(calls);
  const dataUrl = `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}`;
  const t0 = Date.now();
  const d = await rec.complete({
    purpose: "vision.describe",
    messages: [
      { role: "system", content: describeSystem() },
      { role: "user", content: [{ type: "image", dataUrl }, { type: "text", text: "请描述这张照片里的主体。" }] },
    ],
    maxOutputTokens: 700,
    temperature: 0,
    timeoutMs: 12_000,
  });
  const { system } = buildExtractPrompt(pack, spec);
  const res = await rec.complete({
    purpose: "vision.normalize",
    messages: [
      { role: "system", content: system },
      { role: "user", content: `下面是对一张照片的文字描述，请只依据描述，按要求输出 JSON：\n${d.text}` },
    ],
    maxOutputTokens: 1500,
    temperature: 0,
    json: jsonMode === "schema" ? { mode: "schema", name: "feature_extraction", schema: extractJsonSchema(spec) } : { mode: jsonMode },
    timeoutMs: 10_000,
  });
  const r = interpretExtraction(safeJson(res.text), spec, { frontal: true });
  return { status: r?.status ?? "manual", frontal: null, totalMs: Date.now() - t0, items: r?.items ?? [] };
}

const records: Rec[] = [];
const jobs = items.flatMap((row) => Array.from({ length: repeats }, (_, i) => ({ row, repeat: i + 1 })));
let next = 0;
async function worker() {
  while (next < jobs.length) {
    const { row, repeat } = jobs[next++];
    const bytes = new Uint8Array(readFileSync(path.join(root, ".cache", "vision-set", "images", `${row.id}.jpg`)));
    const calls: Call[] = [];
    try {
      const out = method === "b" ? await runB(bytes, calls) : await runA(bytes, calls);
      const extractCalls = calls.filter((c) => c.purpose !== "vision.inspect");
      const last = [...calls].reverse().find((c) => c.purpose === "vision.extract" || c.purpose === "vision.normalize");
      const interp = last ? interpretExtraction(safeJson(last.text), spec, { frontal: out.frontal !== false }) : null;
      records.push({
        id: row.id,
        repeat,
        status: out.status,
        frontal: out.frontal,
        totalMs: out.totalMs,
        extractMs: extractCalls.length ? extractCalls.reduce((a, c) => a + c.ms, 0) : null,
        items: out.items.map((i) => ({ feature: i.feature, value: i.value, confidence: i.confidence })),
        unseen: interp?.unseen ?? [],
        dropped: interp?.dropped ?? [],
        rawValues: interp ? interp.items.length + interp.dropped.length : 0,
        promptTokens: extractCalls.length ? extractCalls.reduce((a, c) => a + c.promptTokens, 0) : null,
        completionTokens: extractCalls.length ? extractCalls.reduce((a, c) => a + c.completionTokens, 0) : null,
        calls: calls.length,
      });
    } catch (e) {
      records.push({ id: row.id, repeat, status: `error:${(e as Error).name}`, frontal: null, totalMs: 0, extractMs: null, items: [], unseen: [], dropped: [], rawValues: 0, promptTokens: null, completionTokens: null, calls: calls.length });
    }
  }
}

console.log(`评测 ${items.length} 张 × ${repeats} 次；方案 ${method.toUpperCase()}；JSON 方式 ${jsonMode}；模型 ${model.info.model}`);
await Promise.all(Array.from({ length: concurrency }, worker));

const pct = (n: number, d: number) => (d ? Math.round((100 * n) / d) : null);
const pctile = (a: number[], p: number) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))] : null;
};
const statusCount: Record<string, number> = {};
for (const r of records) statusCount[r.status] = (statusCount[r.status] ?? 0) + 1;

const featureNames = spec.fields.map((f) => f.feature);
const perFeature: Record<string, unknown> = {};
const ok = records.filter((r) => !r.status.startsWith("error") && r.status !== "rejected");
for (const name of featureNames) {
  const values: Record<string, number> = {};
  let unseen = 0;
  let confSum = 0;
  let confN = 0;
  for (const r of ok) {
    const its = r.items.filter((i) => i.feature === name);
    if (!its.length) unseen++;
    for (const i of its) {
      values[i.value] = (values[i.value] ?? 0) + 1;
      confSum += i.confidence;
      confN++;
    }
  }
  perFeature[name] = { unseen: pct(unseen, ok.length), meanConfidence: confN ? Math.round((confSum / confN) * 100) / 100 : null, values };
}

// 重复一致率：同一张图在多次运行里，某特征的取值集合相同的比例
let consistency: Record<string, number | null> | null = null;
if (repeats > 1) {
  consistency = {};
  const byId = new Map<string, Rec[]>();
  for (const r of ok) byId.set(r.id, [...(byId.get(r.id) ?? []), r]);
  let all = 0;
  let same = 0;
  for (const name of featureNames) {
    let n = 0;
    let s = 0;
    for (const rs of byId.values()) {
      if (rs.length < 2) continue;
      const sets = rs.map((r) => r.items.filter((i) => i.feature === name).map((i) => i.value).sort().join("|"));
      n++;
      if (new Set(sets).size === 1) s++;
    }
    consistency[name] = pct(s, n);
    all += n;
    same += s;
  }
  consistency["总体"] = pct(same, all);
}

const dropped = records.flatMap((r) => r.dropped);
const rawValues = records.reduce((a, r) => a + r.rawValues, 0);
const lat = ok.map((r) => r.totalMs);
const ext = ok.map((r) => r.extractMs).filter((x): x is number => x !== null);
const summary = {
  when: new Date().toISOString(),
  species,
  method,
  jsonMode,
  model: model.info.model,
  images: items.length,
  repeats,
  runs: records.length,
  status: statusCount,
  droppedValues: { count: dropped.length, ofRawValues: pct(dropped.length, rawValues), byReason: dropped.reduce<Record<string, number>>((m, d) => ((m[d.reason] = (m[d.reason] ?? 0) + 1), m), {}), samples: dropped.slice(0, 12) },
  latencyMs: { totalP50: pctile(lat, 50), totalP95: pctile(lat, 95), totalMax: lat.length ? Math.max(...lat) : null, extractP50: pctile(ext, 50), extractP95: pctile(ext, 95), extractMax: ext.length ? Math.max(...ext) : null },
  tokens: {
    extractPrompt: ok.length ? Math.round(ok.reduce((a, r) => a + (r.promptTokens ?? 0), 0) / ok.length) : null,
    extractCompletion: ok.length ? Math.round(ok.reduce((a, r) => a + (r.completionTokens ?? 0), 0) / ok.length) : null,
  },
  consistency,
  perFeature,
};
console.log(JSON.stringify(summary, null, 2));

const target = outFile ? path.resolve(outFile) : path.join(root, ".cache", "vision-eval", "runs", `extract-lib-${method}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
mkdirSync(path.dirname(target), { recursive: true });
writeFileSync(target, JSON.stringify({ summary, records }, null, 2));
console.log(`已写入 ${path.relative(root, target)}`);
