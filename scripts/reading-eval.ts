// 解读评测套件的维护脚本（T5-7）。
//
// 用法（Node 22，仓库根目录）：
//   npx tsx scripts/reading-eval.ts cases              重新生成 30 组输入（排盘引擎、固定时钟），写到 tests/reading/eval/cases.json
//   npx tsx scripts/reading-eval.ts record [--ids a,b]  用真实模型逐组跑，录制模型输出，并重写基线
//   npx tsx scripts/reading-eval.ts baseline            用现有录制回放，重写基线（不联网）。写作器、校验器或短语库改了、输出有意变化时用
//   npx tsx scripts/reading-eval.ts live [--runs N]     真实模型跑一遍，只做断言并打印统计，不写文件（手动工作流用）
//
// 真实模型的配置从环境变量读（LLM_BASE_URL、LLM_API_KEY、LLM_MODEL），也读取仓库根目录的 .env.local（已被 git 忽略）。
// 本脚本只打印模型名、编号和统计数字，不打印密钥与地址；录制文件只存模型输出，不存请求。
// 没配置模型时 record 与 live 直接退出（退出码 2），不会造假数据。

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  fixedClock,
  type ChartJSON,
  type FeaturesJSON,
  type ModelAdapter,
  type PetInput,
} from "../lib/contracts";
import { createChartEngine } from "../lib/chart";
import { loadModelConfig } from "../lib/platform/config";
import { createModelAdapters } from "../lib/platform/model";
import { createFullRecorder } from "../tests/reading/eval/recorder";
import {
  BASELINE_FILE,
  CASES_FILE,
  EVAL_CLOCK_ISO,
  RECORDINGS_DIR,
  SPECIES,
  checkRun,
  loadBaseline,
  loadCases,
  replayAdapter,
  runCase,
  summarize,
  type Baseline,
  type CaseSummary,
  type EvalCase,
} from "../tests/reading/eval/lib";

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

// ---------------------------------------------------------------- 30 组输入

type Pair = [feature: string, value: string];

/** 特征组合：覆盖没有特征、单个特征、只匹配到部分条文、多个强相合、没有任何古籍覆盖等情形。 */
const PROFILES: Record<string, Pair[]> = {
  P0: [],
  P1: [["毛色", "纯黑"], ["眼色", "金"]],
  P2: [["毛色", "纯白"], ["眼色", "银"], ["尾", "长"]],
  P3: [["毛色", "黑白"], ["额纹", "拦截纹"], ["四蹄色", "白"]],
  P4: [["毛色", "三色"], ["眼色", "金"], ["耳", "大"]],
  P5: [["毛色", "纯貍"], ["斑纹", "虎纹"], ["头面形", "圆"]],
  P6: [["毛色", "纯黄"], ["眼色", "金"], ["尾", "长"], ["身", "短"]],
  P7: [["毛色", "黄白"], ["额纹", "一团黑"]],
  P8: [["毛色", "金丝褐"], ["眼色", "异色"]],
  P9: [["毛色", "纯紫"], ["毛", "长"], ["尾", "卷"]],
  P10: [["毛色", "黑白"], ["背色", "黑"], ["腹色", "白"], ["尾色", "白"], ["尾尖", "白点"], ["额纹", "一团黑"]],
  P11: [["眼色", "银"]],
};

type Spec = [id: string, name: string, sex: PetInput["sex"], birth: PetInput["birth"], profile: keyof typeof PROFILES, label: string];
const ex = (year: number, month: number, day: number): PetInput["birth"] => ({ mode: "exact", year, month, day });
const ym = (year: number, month: number, a: [number, number, number]): PetInput["birth"] => ({
  mode: "year_month",
  year,
  month,
  adoption: { year: a[0], month: a[1], day: a[2] },
});
const ad = (year: number, month: number, day: number): PetInput["birth"] => ({ mode: "adoption", year, month, day });

const SPECS: Spec[] = [
  ["e01", "雪团", "female", ex(2021, 6, 15), "P2", "精确生日，白猫银眼"],
  ["e02", "墨墨", "male", ex(2020, 2, 4), "P1", "立春当日"],
  ["e03", "阿橘", "male", ex(2019, 8, 23), "P6", "橘猫"],
  ["e04", "花卷", "female", ex(2022, 1, 20), "P3", "立春前（上一年柱）"],
  ["e05", "团子", "unknown", ex(2023, 11, 7), "P4", "性别未知，三色"],
  ["e06", "年糕", "female", ex(2018, 3, 12), "P5", "纯貍虎纹"],
  ["e07", "煤球", "male", ex(2024, 2, 29), "P10", "闰日，特征多"],
  ["e08", "奶茶", "female", ex(2021, 2, 3), "P7", "立春前一天"],
  ["e09", "元宝", "male", ex(2016, 12, 31), "P8", "年末"],
  ["e10", "糖糖", "female", ex(2025, 7, 1), "P9", "幼猫，长毛"],
  ["e11", "乌云", "male", ex(2012, 5, 20), "P11", "老猫，只有一个特征"],
  ["e12", "豆包", "unknown", ex(2026, 12, 9), "P0", "出生前一天，没有特征"],
  ["e13", "小花", "female", ex(2017, 10, 1), "P3", "黑白"],
  ["e14", "大黄", "male", ex(2014, 4, 18), "P6", "橘猫老年"],
  ["m01", "咪咪", "female", ym(2022, 9, [2022, 12, 1]), "P1", "只知年月"],
  ["m02", "球球", "male", ym(2020, 5, [2020, 8, 15]), "P2", "只知年月"],
  ["m03", "灰灰", "unknown", ym(2023, 3, [2023, 4, 2]), "P5", "只知年月，性别未知"],
  ["m04", "布丁", "female", ym(2019, 12, [2020, 1, 10]), "P10", "年月跨年"],
  ["m05", "点点", "male", ym(2024, 7, [2024, 9, 30]), "P4", "只知年月"],
  ["m06", "嘟嘟", "female", ym(2018, 1, [2018, 2, 4]), "P7", "到家日正好立春"],
  ["m07", "芝麻", "male", ym(2025, 4, [2025, 5, 20]), "P11", "只有一个特征"],
  ["m08", "饭团", "unknown", ym(2021, 10, [2021, 10, 31]), "P0", "没有特征"],
  ["a01", "小满", "unknown", ad(2024, 2, 4), "P3", "到家日起盘，立春当日"],
  ["a02", "黑豆", "male", ad(2022, 8, 8), "P1", "到家日起盘"],
  ["a03", "白白", "female", ad(2026, 12, 5), "P2", "刚到家"],
  ["a04", "栗子", "male", ad(2020, 11, 11), "P6", "到家日起盘"],
  ["a05", "蛋挞", "female", ad(2023, 5, 5), "P9", "到家日起盘"],
  ["a06", "绒绒", "unknown", ad(2019, 2, 19), "P8", "到家日起盘，性别未知"],
  ["a07", "阿福", "male", ad(2021, 12, 25), "P5", "到家日起盘"],
  ["a08", "云朵", "female", ad(2015, 7, 7), "P10", "到家日起盘，特征多"],
];

async function buildCases(): Promise<EvalCase[]> {
  const engine = createChartEngine();
  const clock = fixedClock(EVAL_CLOCK_ISO);
  const cases: EvalCase[] = [];
  for (const [id, name, sex, birth, profile, label] of SPECS) {
    const input: PetInput = { schemaVersion: 1, species: SPECIES, name, sex, birth };
    const chart: ChartJSON = await engine.computeChart(input, clock);
    const pairs = PROFILES[profile];
    const features: FeaturesJSON = {
      schemaVersion: 1,
      species: SPECIES,
      status: pairs.length === 0 ? "manual" : "ok",
      quality: pairs.length === 0 ? null : { isTarget: true, single: true, frontal: true, sharp: true, safe: true, reasons: [] },
      features: pairs.map(([feature, value]) => ({ feature, value, confidence: 0.9, source: "model" as const })),
      model: { provider: "eval", name: "eval-fixed", promptVersion: "eval-v1" },
    };
    cases.push({ id, label, input, chart, features });
  }
  return cases;
}

// ---------------------------------------------------------------- 真实模型

function liveAdapter(recordDir: string | null): { adapter: ModelAdapter; modelName: string } {
  loadEnvFile(path.join(process.cwd(), ".env.local"));
  if (!process.env.LLM_BASE_URL || !process.env.LLM_API_KEY || !process.env.LLM_MODEL) {
    console.error("没有配置文本模型（LLM_BASE_URL、LLM_API_KEY、LLM_MODEL），不做真实调用。");
    process.exit(2);
  }
  const config = loadModelConfig({ ...process.env, MODEL_MODE: "live", MODEL_RECORD_DIR: "" } as NodeJS.ProcessEnv);
  const live = createModelAdapters(config).text;
  return { adapter: recordDir ? createFullRecorder(live, recordDir) : live, modelName: process.env.LLM_MODEL };
}

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    }),
  );
}

async function replayAll(cases: EvalCase[]): Promise<{ summaries: Record<string, CaseSummary>; stale: string[]; problems: string[] }> {
  const summaries: Record<string, CaseSummary> = {};
  const stale: string[] = [];
  const problems: string[] = [];
  for (const c of cases) {
    const { adapter, misses } = replayAdapter();
    const run = await runCase(c, adapter);
    if (misses.length > 0) stale.push(c.id);
    summaries[c.id] = summarize(run);
    for (const p of checkRun(c, run)) problems.push(`${c.id}：${p}`);
  }
  return { summaries, stale, problems };
}

function writeBaseline(summaries: Record<string, CaseSummary>, recordedWith: string): void {
  const out: Baseline = { schemaVersion: 1, recordedWith, cases: summaries };
  writeFileSync(BASELINE_FILE, JSON.stringify(out, null, 2) + "\n", "utf8");
}

function printStats(label: string, summaries: Record<string, CaseSummary>): void {
  const list = Object.values(summaries);
  const rules = list.filter((s) => s.generatedBy === "rules");
  const reasons = new Map<string, number>();
  for (const s of rules) reasons.set(s.degradedReason ?? "?", (reasons.get(s.degradedReason ?? "?") ?? 0) + 1);
  console.log(`${label}：共 ${list.length} 组；模型版 ${list.length - rules.length}，降级 ${rules.length}${rules.length ? `（${[...reasons].map(([k, v]) => `${k} ${v}`).join("，")}）` : ""}；重试 ${list.filter((s) => s.retried).length}；中途重置 ${list.filter((s) => s.resets > 0).length}`);
}

// ---------------------------------------------------------------- 命令

async function main(): Promise<void> {
  const cmd = process.argv[2];

  if (cmd === "cases") {
    const cases = await buildCases();
    mkdirSync(path.dirname(CASES_FILE), { recursive: true });
    writeFileSync(CASES_FILE, JSON.stringify(cases, null, 2) + "\n", "utf8");
    console.log(`已写入 ${cases.length} 组输入。`);
    return;
  }

  if (cmd === "baseline") {
    const { summaries, stale, problems } = await replayAll(loadCases());
    if (stale.length > 0) {
      console.error(`录制已过期（回放时没找到录制）：${stale.join("、")}。请先 record。`);
      process.exit(1);
    }
    if (problems.length > 0) {
      console.error(problems.join("\n"));
      process.exit(1);
    }
    const prev = existsSync(BASELINE_FILE) ? loadBaseline().recordedWith : "unknown";
    writeBaseline(summaries, prev);
    printStats("基线已更新", summaries);
    return;
  }

  if (cmd === "record") {
    const all = loadCases();
    const only = arg("ids", "").split(",").filter(Boolean);
    const cases = only.length > 0 ? all.filter((c) => only.includes(c.id)) : all;
    const { adapter, modelName } = liveAdapter(RECORDINGS_DIR);
    if (only.length === 0 && existsSync(RECORDINGS_DIR)) {
      for (const f of readdirSync(RECORDINGS_DIR)) if (f.endsWith(".json")) rmSync(path.join(RECORDINGS_DIR, f));
    }
    mkdirSync(RECORDINGS_DIR, { recursive: true });

    let todo = cases;
    for (let round = 1; round <= 3 && todo.length > 0; round++) {
      console.log(`第 ${round} 轮：真实调用 ${todo.length} 组（模型 ${modelName}）`);
      await pool(todo, 3, async (c) => {
        await runCase(c, adapter);
        process.stderr.write(".");
      });
      process.stderr.write("\n");
      // 回放一遍：边写边送的第一节若被校验中止，那次请求不会被录下来，回放就对不上，换一次采样重录
      const check = await replayAll(todo);
      todo = todo.filter((c) => check.stale.includes(c.id));
      if (todo.length > 0) console.log(`回放对不上的：${todo.map((c) => c.id).join("、")}`);
    }
    const final = await replayAll(all);
    if (final.stale.length > 0) {
      console.error(`仍有录制对不上：${final.stale.join("、")}，请再跑一次 record --ids ${final.stale.join(",")}`);
      process.exit(1);
    }
    if (final.problems.length > 0) {
      console.error(final.problems.join("\n"));
      process.exit(1);
    }
    writeBaseline(final.summaries, modelName);
    printStats("录制完成", final.summaries);
    return;
  }

  if (cmd === "live") {
    const { adapter, modelName } = liveAdapter(null);
    const cases = loadCases();
    const runs = Math.max(1, Number(arg("runs", "1")));
    const summaries: Record<string, CaseSummary> = {};
    const problems: string[] = [];
    const total: number[] = [];
    const first: number[] = [];
    await pool(cases, 3, async (c) => {
      for (let i = 0; i < runs; i++) {
        const t0 = Date.now();
        const run = await runCase(c, adapter);
        total.push(Date.now() - t0);
        if (run.firstDeltaMs !== null) first.push(run.firstDeltaMs);
        summaries[c.id] = summarize(run);
        for (const p of checkRun(c, run)) problems.push(`${c.id}：${p}`);
        process.stderr.write(".");
      }
    });
    process.stderr.write("\n");
    printStats(`真实模型 ${modelName}`, summaries);
    const pct = (xs: number[], p: number): string => {
      const sorted = [...xs].sort((a, b) => a - b);
      return sorted.length === 0 ? "-" : `${(sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] / 1000).toFixed(1)}s`;
    };
    console.log(`首字 p50 ${pct(first, 50)}，p95 ${pct(first, 95)}（并发 3 路，含排队）；整篇 p50 ${pct(total, 50)}，p95 ${pct(total, 95)}`);
    if (problems.length > 0) {
      console.error(`断言不通过 ${problems.length} 条：\n${problems.join("\n")}`);
      process.exit(1);
    }
    console.log("全部断言通过。");
    return;
  }

  console.error("用法：reading-eval.ts cases | record [--ids a,b] | baseline | live [--runs N]");
  process.exit(2);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
