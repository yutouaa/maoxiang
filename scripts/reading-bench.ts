// 文本模型联调与对比：用真实模型跑解读写作器，统计速度、占位符遵守率、校验通过率与用量。
//
// 用法（Node 22，仓库根目录）：
//   npx tsx scripts/reading-bench.ts --runs 20 --models deepseek-flash,deepseek-flash-economy --reasoning none
//
// 配置从环境变量读（LLM_BASE_URL、LLM_API_KEY、LLM_MODEL），也会读取仓库根目录的 .env.local（已被 git 忽略）。
// 本脚本只打印模型名和统计数字，不打印密钥、地址，也不把原始输出写进仓库。
// 没配置模型时直接退出，不会造假数据。

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { catFixtures } from "../fixtures";
import { fixedClock, type ModelAdapter, type ModelRequest, type ReadingContext } from "../lib/contracts";
import { createLoreMatcher, describeHits } from "../lib/lore";
import { createModelAdapters } from "../lib/platform/model";
import { loadModelConfig } from "../lib/platform/config";
import {
  assembleSection,
  composeSection,
  createReadingWriter,
  loadCritic,
  loadPhrases,
  loadPrompts,
  planReading,
  violationStrings,
  type ReadingSectionKey,
  type WriterOptions,
} from "../lib/reading";
import { loadLoreMatcher } from "../lib/lore";

function loadEnvFile(file: string): void {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const pct = (xs: number[], p: number): number => {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
const fmt = (n: number): string => (Number.isNaN(n) ? "-" : `${(n / 1000).toFixed(1)}s`);

interface CallLog {
  purpose: string;
  ms: number;
  firstByteMs: number | null;
  outTokens: number | null;
  reasoningTokens: number | null;
  finish: string | null;
  error: string | null;
  text: string;
}

/** 给适配器套一层计时与记录，不改变行为。 */
function instrument(inner: ModelAdapter, log: CallLog[]): ModelAdapter {
  return {
    info: inner.info,
    async complete(req: ModelRequest) {
      const t0 = Date.now();
      const entry: CallLog = { purpose: req.purpose, ms: 0, firstByteMs: null, outTokens: null, reasoningTokens: null, finish: null, error: null, text: "" };
      log.push(entry);
      try {
        const r = await inner.complete(req);
        entry.ms = Date.now() - t0;
        entry.firstByteMs = entry.ms;
        entry.text = r.text;
        entry.finish = r.finishReason;
        entry.outTokens = r.usage.completionTokens;
        entry.reasoningTokens = r.usage.reasoningTokens;
        return r;
      } catch (e) {
        entry.ms = Date.now() - t0;
        entry.error = (e as { code?: string }).code ?? "error";
        throw e;
      }
    },
    async *stream(req: ModelRequest) {
      const t0 = Date.now();
      const entry: CallLog = { purpose: req.purpose, ms: 0, firstByteMs: null, outTokens: null, reasoningTokens: null, finish: null, error: null, text: "" };
      log.push(entry);
      try {
        for await (const ev of inner.stream(req)) {
          if (ev.type === "delta") {
            entry.firstByteMs ??= Date.now() - t0;
            entry.text += ev.text;
          } else if (ev.type === "finish") entry.finish = ev.finishReason;
          else if (ev.type === "usage") {
            entry.outTokens = ev.usage.completionTokens;
            entry.reasoningTokens = ev.usage.reasoningTokens;
          }
          yield ev;
        }
        entry.ms = Date.now() - t0;
      } catch (e) {
        entry.ms = Date.now() - t0;
        entry.error = (e as { code?: string }).code ?? "error";
        throw e;
      }
    },
  };
}

interface Scenario {
  name: string;
  ctx: ReadingContext;
}

type CatFixture = (typeof catFixtures)[keyof typeof catFixtures];

function scenarios(root: string): Scenario[] {
  const matcher = createLoreMatcher({ root });
  const base: CatFixture = catFixtures.exact;
  const make = (name: string, f: [string, string][], from: CatFixture = base): Scenario => {
    const features = { ...base.features, features: f.map(([feature, value]) => ({ feature, value, confidence: 0.9, source: "model" as const })) };
    return {
      name,
      ctx: {
        species: "cat",
        input: from.record.input,
        chart: from.chart,
        features,
        lore: matcher.match("cat", features),
        clock: fixedClock("2026-12-10T12:00:00+08:00"),
      },
    };
  };
  const fromFixture = (name: string, s: CatFixture): Scenario => ({
    name,
    ctx: { species: "cat", input: s.record.input, chart: s.chart, features: s.features, lore: matcher.match("cat", s.features), clock: fixedClock("2026-12-10T12:00:00+08:00") },
  });
  return [
    fromFixture("样例·纯白黑尾金眼", catFixtures.exact),
    fromFixture("样例·纯黑", catFixtures.yearMonth),
    fromFixture("样例·黑腹白", catFixtures.adoption),
    make("三色银眼", [["毛色", "三色"], ["眼色", "银"]]),
    make("黑白拦截纹", [["毛色", "黑白"], ["额纹", "拦截纹"], ["四蹄色", "白"]], catFixtures.yearMonth),
    make("纯貍虎纹头圆", [["毛色", "纯貍"], ["斑纹", "虎纹"], ["头面形", "圆"]], catFixtures.adoption),
    make("纯黄金眼长尾", [["毛色", "纯黄"], ["眼色", "金"], ["尾", "长"]]),
  ];
}

async function main(): Promise<void> {
  const root = process.cwd();
  loadEnvFile(path.join(root, ".env.local"));
  const runs = Number(arg("runs", "20"));
  const reasoning = arg("reasoning", "none") as "none" | "default";
  const liveFront = arg("live", "on") !== "off";
  const models = arg("models", process.env.LLM_MODEL ?? "").split(",").filter(Boolean);
  if (!process.env.LLM_BASE_URL || !process.env.LLM_API_KEY || models.length === 0) {
    console.error("没有配置文本模型（LLM_BASE_URL、LLM_API_KEY、LLM_MODEL），不做联调。");
    process.exit(2);
  }

  const critic = loadCritic("cat", root);
  const prompts = loadPrompts("cat", root);
  const phrases = loadPhrases("cat", root);
  const matcher = loadLoreMatcher("cat", { root });
  const compose = { prompts, phrases, faces: { vocab: matcher.vocab, minConfidence: matcher.model.config.minConfidence } };
  const list = scenarios(root);
  const outDir = arg("out", "");
  const verbose = process.argv.includes("--verbose");

  for (const modelName of models) {
    const config = loadModelConfig({ ...process.env, MODEL_MODE: "live", LLM_MODEL: modelName, MODEL_RECORD_DIR: "" } as NodeJS.ProcessEnv);
    const adapter = createModelAdapters(config).text;
    const first: number[] = [];
    const total: number[] = [];
    const sectionMs = new Map<string, number[]>();
    const rulesSeen = new Map<string, number>();
    let degraded = 0;
    let retried = 0;
    let firstPassFail = 0;
    let firstPassTotal = 0;
    const ruleCounts = new Map<string, number>();
    let placeholderDropped = 0;
    let placeholderUsed = 0;
    let outTokens = 0;
    let reasoningTokens = 0;
    let calls = 0;
    const dump: unknown[] = [];

    for (let i = 0; i < runs; i++) {
      const sc = list[i % list.length];
      const log: CallLog[] = [];
      const writer = createReadingWriter({
        model: instrument(adapter, log),
        root,
        options: { reasoning, liveFront } satisfies Partial<WriterOptions>,
      });
      const t0 = Date.now();
      let firstDelta: number | null = null;
      let reading = null as null | { generatedBy: string; degradedReason: string | null; critic: { retried: boolean; violations: string[] } };
      for await (const ev of writer.write(sc.ctx)) {
        if (ev.type === "delta") firstDelta ??= Date.now() - t0;
        if (ev.type === "reading") reading = ev.data;
      }
      const ms = Date.now() - t0;
      if (firstDelta !== null) first.push(firstDelta);
      total.push(ms);
      if (reading?.generatedBy === "rules") {
        degraded += 1;
        rulesSeen.set(reading.degradedReason ?? "?", (rulesSeen.get(reading.degradedReason ?? "?") ?? 0) + 1);
      }
      if (reading?.critic.retried) retried += 1;
      if (verbose && reading?.generatedBy === "rules") console.log(`\n[${sc.name}] 降级：${reading.degradedReason}；${reading.critic.violations.join("；")}`);

      // 每个请求的耗时与用量；每一节第一次的原始输出再过一遍校验，看模型本身守不守规矩
      const inputs = {
        pet: { name: sc.ctx.input.name, sex: sc.ctx.input.sex },
        chart: sc.ctx.chart,
        features: (sc.ctx.features?.features ?? []).map((f) => ({ ...f })),
        hits: describeHits("cat", sc.ctx.lore.hits, sc.ctx.features, { root }),
      };
      const plan = planReading(inputs, compose);
      const seenFirst = new Set<string>();
      for (const c of log) {
        calls += 1;
        const key = c.purpose.replace("reading.", "") as ReadingSectionKey;
        (sectionMs.get(key) ?? sectionMs.set(key, []).get(key))!.push(c.ms);
        outTokens += c.outTokens ?? 0;
        reasoningTokens += c.reasoningTokens ?? 0;
        if (c.error || !c.text) continue;
        if (seenFirst.has(key)) {
          if (verbose) {
            const sp2 = composeSection(key, inputs, plan, compose);
            const v2 = critic.check({ key, text: c.text, chars: sp2.chars, inputs, plan, allowed: sp2.material.allowed });
            console.log(`\n[${sc.name} / ${key}] 重试：${v2.passed ? "通过" : violationStrings(v2).join("；")}\n${c.text}`);
          }
          continue;
        }
        seenFirst.add(key);
        const sp = composeSection(key, inputs, plan, compose);
        const verdict = critic.check({ key, text: c.text, chars: sp.chars, inputs, plan, allowed: sp.material.allowed });
        firstPassTotal += 1;
        if (!verdict.passed) {
          firstPassFail += 1;
          if (verbose) console.log(`\n[${sc.name} / ${key}] ${violationStrings(verdict).join("；")}\n${c.text}`);
          for (const v of violationStrings(verdict)) {
            const rule = v.split("：")[0];
            ruleCounts.set(rule, (ruleCounts.get(rule) ?? 0) + 1);
          }
        }
        if (key === "face") {
          const a = assembleSection(c.text, sp.material.allowed);
          placeholderDropped += a.dropped.length;
          placeholderUsed += a.citations.length;
        }
      }
      dump.push({ scenario: sc.name, ms, firstDelta, generatedBy: reading?.generatedBy, degradedReason: reading?.degradedReason, calls: log.map((c) => ({ purpose: c.purpose, ms: c.ms, error: c.error, finish: c.finish, text: c.text })) });
      process.stderr.write(`.`);
    }
    process.stderr.write("\n");

    console.log(`\n## ${modelName}（推理 ${reasoning}，第一节边写边送 ${liveFront ? "开" : "关"}，${runs} 次）`);
    console.log(`- 首字：p50 ${fmt(pct(first, 50))}，p95 ${fmt(pct(first, 95))}（${first.length}/${runs} 次有流式输出）`);
    console.log(`- 整篇完成：p50 ${fmt(pct(total, 50))}，p95 ${fmt(pct(total, 95))}，最长 ${fmt(Math.max(...total))}`);
    console.log(`- 降级到规则版：${degraded}/${runs}${degraded ? `（${[...rulesSeen].map(([k, v]) => `${k} ${v}`).join("，")}）` : ""}；发生过重试：${retried}/${runs}`);
    console.log(`- 每一节第一次输出一次通过校验：${firstPassTotal - firstPassFail}/${firstPassTotal}${ruleCounts.size ? `；不通过的规则：${[...ruleCounts].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("，")}` : ""}`);
    console.log(`- 面相节占位符：引用 ${placeholderUsed} 处，被丢弃 ${placeholderDropped} 处`);
    console.log(`- 单次请求耗时 p50/p95：${[...sectionMs].map(([k, v]) => `${k} ${fmt(pct(v, 50))}/${fmt(pct(v, 95))}`).join("，")}`);
    console.log(`- 用量：${calls} 次请求，输出 token 共 ${outTokens}（其中推理 ${reasoningTokens}），每篇平均 ${Math.round(outTokens / runs)}`);
    if (outDir) writeFileSync(path.join(outDir, `bench-${modelName}-${reasoning}.json`), JSON.stringify(dump, null, 1));
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
