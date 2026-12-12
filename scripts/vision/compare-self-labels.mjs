/**
 * 把一次抽取评测的逐图结果对照自标参照（fixtures/vision/self-labels.json）。
 *
 * 做法：同一张图重复多次时，每个特征取多数答案（没答记为 null）；答案与标注时的 answers 一致的格子，沿用原标签；
 * 答案变了的格子，原标签作废，列出来，要重新看图标（标注者仍是模型，见 docs/vision-eval.md §9.2）。
 *
 * 运行：
 *   node scripts/vision/compare-self-labels.mjs <评测输出.json> [--labels fixtures/vision/self-labels.json] [--base v1|v2] [--json]
 * --base v1（默认）对照 T5 改词表之前标的答案与标签，v2 对照改词表后重标的 rows[].v2。
 * 评测输出来自 `npx tsx scripts/vision/eval-extract.ts --ids-from fixtures/vision/self-labels.json --repeats 5 --out <文件>`。
 * 只读文件，不联网，不打印密钥。
 */
import { readFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const runFile = args.find((a, i) => !a.startsWith("--") && !(i > 0 && ["--labels", "--base"].includes(args[i - 1])));
if (!runFile) {
  console.error("用法：node scripts/vision/compare-self-labels.mjs <评测输出.json> [--labels 文件] [--base v1|v2] [--json]");
  process.exit(2);
}
const labelsPath = path.resolve(flag("labels") ?? path.join(import.meta.dirname, "..", "..", "fixtures", "vision", "self-labels.json"));
const labels = JSON.parse(readFileSync(labelsPath, "utf8"));
const run = JSON.parse(readFileSync(path.resolve(runFile), "utf8"));
const excluded = new Set(labels.excludedFromStats ?? []);
const base = flag("base") ?? "v1";
if (!["v1", "v2"].includes(base)) {
  console.error("--base 只能是 v1 或 v2");
  process.exit(2);
}
const rows = labels.rows.map((r) => (base === "v2" ? { n: r.n, id: r.id, answers: r.v2?.answers ?? r.answers, labels: r.v2?.labels ?? r.labels } : r));
const features = Object.keys(rows[0].answers);

/** 每张图每个特征的多数答案；多次里没出现算 null。 */
function majority(records) {
  const byId = new Map();
  for (const r of records) {
    if (r.status === "rejected") continue;
    if (!byId.has(r.id)) byId.set(r.id, []);
    byId.get(r.id).push(r);
  }
  const out = new Map();
  for (const [id, rs] of byId) {
    const per = {};
    for (const f of features) {
      const counts = new Map();
      for (const r of rs) {
        const hit = (r.items ?? []).find((i) => i.feature === f);
        const v = hit ? hit.value : null;
        counts.set(v, (counts.get(v) ?? 0) + 1);
      }
      per[f] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    }
    out.set(id, per);
  }
  return out;
}

const now = majority(run.records ?? []);
const stat = Object.fromEntries(features.map((f) => [f, { 沿用: 0, 变了: 0, 对: 0, 错: 0, 看: 0, "—": 0 }]));
const changed = [];
const missing = [];

for (const row of rows) {
  if (excluded.has(row.n)) continue;
  const cur = now.get(row.id);
  if (!cur) {
    missing.push(row.n);
    continue;
  }
  for (const f of features) {
    if ((cur[f] ?? null) === (row.answers[f] ?? null)) {
      stat[f].沿用++;
      stat[f][row.labels[f] ?? "看"]++;
    } else {
      stat[f].变了++;
      changed.push({ n: row.n, feature: f, 原答案: row.answers[f], 原标签: row.labels[f], 现答案: cur[f] });
    }
  }
}

if (args.includes("--json")) {
  console.log(JSON.stringify({ stat, changed, missing }, null, 2));
} else {
  console.log(`参照：${path.relative(process.cwd(), labelsPath)}；评测：${path.relative(process.cwd(), path.resolve(runFile))}`);
  if (missing.length) console.log(`这些编号没有可用的新结果（被拒或没跑）：${missing.join("、")}`);
  console.log("\n特征\t答案没变\t变了\t其中 对/错/看不出/没答（只算没变的格子）");
  for (const f of features) {
    const s = stat[f];
    console.log(`${f}\t${s.沿用}\t${s.变了}\t${s.对}/${s.错}/${s.看}/${s["—"]}`);
  }
  console.log(`\n答案变了的格子（${changed.length} 个），原标签作废，需要重新看图：`);
  for (const c of changed) console.log(`#${c.n} ${c.feature}：${c.原答案 ?? "（没答）"}（原标 ${c.原标签}）→ ${c.现答案 ?? "（没答）"}`);
}
