/**
 * 质检评测：用真实的 lib/vision（createVisionAdapter）与 .env.local 里的真模型，对测试集清单里的图跑一遍，
 * 按组统计拒绝率、原因码是否正确、延迟。验收线（任务书 T4-3）：反例拒绝率 ≥ 90%，正例误拒 ≤ 10%，原因码正确。
 *
 * 运行：npx tsx scripts/vision/eval-inspect.ts [--roles A,B,C,D,E,F,H] [--limit N] [--concurrency N] [--json-mode object|schema|prompt] [--out 文件]
 * 开发容器里 Node 的 fetch 不读 HTTPS_PROXY，需要加 NODE_USE_ENV_PROXY=1；Windows 本机不需要。
 *
 * 只打印汇总，不打印密钥；图片从 .cache/vision-set/images 读（先跑 scripts/fetch-vision-set.mjs），不落盘、不进日志。
 * 注意：清单里的 B 到 F 组与 H 组（野生猫科）是反例，A 组是正例；G 组（侧脸、背影）还没有（需要放行 huggingface.co）。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fixedClock } from "../../lib/contracts";
import { loadModelConfig } from "../../lib/platform/config";
import { createModelAdapters } from "../../lib/platform/model";
import { createVisionAdapter, type JsonMode } from "../../lib/vision";

const root = path.resolve(import.meta.dirname, "..", "..");
const envFile = path.join(root, ".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

interface Row {
  id: string;
  role: string;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const species = arg("species") ?? "cat";
const roles = new Set((arg("roles") ?? "A,B,C,D,E,F,H").split(",").map((s) => s.trim().toUpperCase()));
const limit = arg("limit") ? Number(arg("limit")) : Infinity;
const concurrency = Math.max(1, Number(arg("concurrency") ?? 4));
const jsonMode = (arg("json-mode") ?? process.env.VISION_JSON_MODE ?? "object") as JsonMode;
const outFile = arg("out");

/** 每组预期出现的原因码（正例 A 没有）。 */
const EXPECTED: Record<string, string> = { B: "not_target", C: "multiple_subjects", D: "person_in_frame", E: "too_small", F: "blurry", H: "not_target" };

const config = loadModelConfig({ ...process.env, MODEL_MODE: "live" });
const { vision: model } = createModelAdapters(config);
const adapter = createVisionAdapter({ model, clock: fixedClock("2026-12-10T00:00:00+08:00"), jsonMode });

const manifest = readFileSync(path.join(root, "fixtures", "vision", "manifest.jsonl"), "utf8")
  .split(/\r?\n/)
  .filter(Boolean)
  .map((l) => JSON.parse(l) as Row);
const perRole: Record<string, number> = {};
const items = manifest.filter((r) => {
  if (!roles.has(r.role)) return false;
  if (!existsSync(path.join(root, ".cache", "vision-set", "images", `${r.id}.jpg`))) return false;
  perRole[r.role] = (perRole[r.role] ?? 0) + 1;
  return perRole[r.role] <= limit;
});

interface Rec {
  id: string;
  role: string;
  status: string;
  reasons: string[];
  frontal: boolean | null;
  ms: number;
}
const records: Rec[] = [];
let next = 0;
async function worker() {
  while (next < items.length) {
    const row = items[next++];
    const bytes = readFileSync(path.join(root, ".cache", "vision-set", "images", `${row.id}.jpg`));
    const t0 = Date.now();
    const f = await adapter.analyze(species, { bytes: new Uint8Array(bytes), mimeType: "image/jpeg" });
    records.push({ id: row.id, role: row.role, status: f.status, reasons: f.quality?.reasons ?? [], frontal: f.quality?.frontal ?? null, ms: Date.now() - t0 });
  }
}
console.log(`评测 ${items.length} 张；JSON 方式 ${jsonMode}；模型 ${model.info.model}`);
await Promise.all(Array.from({ length: concurrency }, worker));

const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(0)}%` : "—");
const pctile = (a: number[], p: number) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))] : null;
};
const byRole: Record<string, unknown> = {};
for (const role of [...roles].sort()) {
  const rs = records.filter((r) => r.role === role);
  if (!rs.length) continue;
  const rejected = rs.filter((r) => r.status === "rejected");
  const reasons: Record<string, number> = {};
  for (const r of rejected) for (const x of r.reasons) reasons[x] = (reasons[x] ?? 0) + 1;
  const expected = EXPECTED[role];
  byRole[role] = {
    n: rs.length,
    rejected: pct(rejected.length, rs.length),
    accepted: pct(rs.length - rejected.length, rs.length),
    expectedReason: expected ?? null,
    reasonCorrectAmongRejected: expected ? pct(rejected.filter((r) => r.reasons.includes(expected)).length, rejected.length) : null,
    reasons,
    sideFaceAmongAccepted: pct(rs.filter((r) => r.status !== "rejected" && r.frontal === false).length, rs.length - rejected.length),
  };
}
const pos = records.filter((r) => r.role === "A");
const neg = records.filter((r) => r.role in EXPECTED);
const unavailable = records.filter((r) => r.reasons.includes("check_unavailable")).length;
const lat = records.map((r) => r.ms);
const summary = {
  when: new Date().toISOString(),
  species,
  jsonMode,
  model: model.info.model,
  n: records.length,
  byRole,
  gate: {
    negativeReject: pct(neg.filter((r) => r.status === "rejected").length, neg.length),
    negativeReasonCorrect: pct(neg.filter((r) => r.reasons.includes(EXPECTED[r.role])).length, neg.length),
    positiveFalseReject: pct(pos.filter((r) => r.status === "rejected").length, pos.length),
    note: "验收线：反例拒绝率 ≥ 90%，正例误拒 ≤ 10%，原因码正确。G 组（侧脸、背影）未测。",
  },
  checkUnavailable: unavailable,
  latencyMs: { p50: pctile(lat, 50), p95: pctile(lat, 95), max: lat.length ? Math.max(...lat) : null },
};
console.log(JSON.stringify(summary, null, 2));

const target = outFile ? path.resolve(outFile) : path.join(root, ".cache", "vision-eval", "runs", `inspect-lib-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
mkdirSync(path.dirname(target), { recursive: true });
writeFileSync(target, JSON.stringify({ summary, records }, null, 2));
console.log(`已写入 ${path.relative(root, target)}`);
