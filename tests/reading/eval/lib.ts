// 评测套件的公共部分：30 组固定输入、跑一组、逐条断言、汇总成可比对的摘要。
// 测试（回放）与 scripts/reading-eval.ts（录制、手动真模型）共用，两边的断言完全一致。
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkEventSequence,
  checkReadingInvariants,
  fixedClock,
  readingSchema,
  streamEventSchema,
  type ChartJSON,
  type FeaturesJSON,
  type ModelAdapter,
  type ModelRequest,
  type ModelStreamEvent,
  type PetInput,
  type ReadingContext,
  type ReadingEvent,
  type ReadingJSON,
  type StreamEvent,
} from "../../../lib/contracts";
import { createReplayModel } from "../../../lib/platform/model";
import { createLoreMatcher, loadLore } from "../../../lib/lore";
import { createReadingWriter, findRedlines, loadRedline, type WriterOptions } from "../../../lib/reading";

export const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
export const SPECIES = "cat";
export const EVAL_DIR = path.join(ROOT, "tests", "reading", "eval");
export const CASES_FILE = path.join(EVAL_DIR, "cases.json");
export const BASELINE_FILE = path.join(EVAL_DIR, "baseline.json");
export const RECORDINGS_DIR = path.join(EVAL_DIR, "recordings");
/** 排盘与解读用同一个固定时钟，流年流月才不会随日期漂移。 */
export const EVAL_CLOCK_ISO = "2026-12-10T04:00:00Z";

export interface EvalCase {
  id: string;
  label: string;
  input: PetInput;
  chart: ChartJSON;
  features: FeaturesJSON;
}

export function loadCases(file: string = CASES_FILE): EvalCase[] {
  return JSON.parse(readFileSync(file, "utf8")) as EvalCase[];
}

let matcher: ReturnType<typeof createLoreMatcher> | undefined;

export function contextOf(c: EvalCase, extra: Partial<ReadingContext> = {}): ReadingContext {
  matcher ??= createLoreMatcher({ root: ROOT });
  return {
    species: SPECIES,
    input: { name: c.input.name, sex: c.input.sex, mode: c.input.birth.mode },
    chart: c.chart,
    features: c.features,
    lore: matcher.match(SPECIES, c.features),
    clock: fixedClock(EVAL_CLOCK_ISO),
    ...extra,
  };
}

export interface CaseRun {
  events: ReadingEvent[];
  reading: ReadingJSON;
  /** 最后一次 reset 之后送出的每一块文字（界面上实际看到的流式内容）。 */
  deltas: string[];
  resets: number;
  /** 从开始写到第一块文字送出的毫秒数（没有流式输出时为 null）。回放时没有意义。 */
  firstDeltaMs: number | null;
}

export async function runCase(
  c: EvalCase,
  model: ModelAdapter,
  opts: { ctx?: Partial<ReadingContext>; options?: Partial<WriterOptions> } = {},
): Promise<CaseRun> {
  const ctx = contextOf(c, opts.ctx);
  const writer = createReadingWriter({ model, clock: ctx.clock, root: ROOT, options: opts.options });
  const events: ReadingEvent[] = [];
  const t0 = Date.now();
  let firstDeltaMs: number | null = null;
  for await (const e of writer.write(ctx)) {
    if (e.type === "delta") firstDeltaMs ??= Date.now() - t0;
    events.push(e);
  }
  const last = events.at(-1);
  if (!last || last.type !== "reading") throw new Error(`${c.id}：没有以 reading 结束`);
  let deltas: string[] = [];
  let resets = 0;
  for (const e of events) {
    if (e.type === "reset") {
      deltas = [];
      resets += 1;
    } else if (e.type === "delta") deltas.push(e.data.text);
  }
  return { events, reading: last.data, deltas, resets, firstDeltaMs };
}

// ---------------------------------------------------------------- 断言

const LEAK = /[〔〕【】]|引[:：]\s*[A-Za-z0-9]/;

/** 返回问题列表，空数组表示这一组全部通过。 */
export function checkRun(c: EvalCase, run: CaseRun): string[] {
  const out: string[] = [];
  const ctx = contextOf(c);
  const { reading } = run;
  const name = c.input.name;

  // 事件顺序与形状
  const full: StreamEvent[] = [
    { type: "lore", data: ctx.lore },
    ...run.events,
    { type: "done", data: { id: "evalCase0000000000001", shareUrl: `/${SPECIES}/r/evalCase0000000000001` } },
  ];
  out.push(...checkEventSequence(full).map((p) => `事件：${p}`));
  full.forEach((e, i) => {
    const r = streamEventSchema.safeParse(e);
    if (!r.success) out.push(`事件 ${i + 1} 形状不对：${r.error.issues[0]?.message}`);
  });

  // 解读本身的形状与引文不变式
  const parsed = readingSchema.safeParse(reading);
  if (!parsed.success) out.push(...parsed.error.issues.map((i) => `解读形状：${i.message}`));
  else out.push(...checkReadingInvariants(parsed.data).map((p) => `不变式：${p}`));
  if (reading.generatedBy === "llm" && (reading.degradedReason !== null || !reading.critic.passed)) {
    out.push("模型版却带了降级原因或校验未通过");
  }
  if (reading.generatedBy === "rules" && reading.degradedReason === null) out.push("规则版没有降级原因");

  // 古籍：展示集与被过滤的
  const lore = loadLore(SPECIES, { root: ROOT });
  const byId = new Map(lore.all.map((e) => [e.id, e]));
  const shown = new Set(lore.index.entries.map((e) => e.id));
  const filtered = lore.all.filter((e) => !shown.has(e.id));
  const redline = loadRedline(SPECIES, ROOT);

  // 引文：展示的每一条都等于数据里的 quote，且只来自展示集
  for (const cit of reading.citations) {
    const e = byId.get(cit.id);
    if (!e) out.push(`引文 ${cit.id} 不在古籍里`);
    else if (e.quote !== cit.quote) out.push(`引文 ${cit.id} 与古籍原文不一致`);
    if (!shown.has(cit.id)) out.push(`引文 ${cit.id} 属于被过滤的条目（隐藏或贬义）`);
    if (!ctx.lore.hits.some((h) => h.entryId === cit.id)) out.push(`引文 ${cit.id} 不在这次的命中里`);
  }

  const citedBooks = new Map(reading.citations.map((x) => [x.id, x.book]));
  for (const section of reading.sections) {
    for (const [bi, block] of section.blocks.entries()) {
      const where = `${section.key}[${bi}]`;
      let rest = block.text;
      for (const id of block.citeIds) {
        const quote = byId.get(id)?.quote;
        if (!quote) {
          out.push(`${where}：引了不存在的 ${id}`);
          continue;
        }
        const marker = `「${quote}」`;
        if (!rest.includes(marker)) out.push(`${where}：没有按原文插入 ${id}`);
        else rest = rest.replace(marker, "");
      }
      if (/[「」]/.test(rest)) out.push(`${where}：出现不是古籍原文的引号`);
      const free = name ? rest.split(name).join("") : rest;

      // 依据标签
      if (block.basis === "classic" && block.citeIds.length === 0) out.push(`${where}：标了古籍却没有引文`);
      if (block.basis === "derived" && (block.citeIds.length > 0 || block.text.includes("「"))) {
        out.push(`${where}：标了推演却带引文`);
      }

      // 占位符不外泄
      if (LEAK.test(free)) out.push(`${where}：正文里有占位符的残留`);

      // 越界词
      for (const h of findRedlines(free, redline)) out.push(`${where}：越界词「${h.term}」（${h.group}）`);

      // 书名只能出现在引了条文的块里，且与所引的出处一致
      for (const m of free.matchAll(/《([^》]+)》/g)) {
        const books = block.citeIds.map((id) => citedBooks.get(id));
        if (!books.includes(m[1])) out.push(`${where}：书名《${m[1]}》与本块所引的出处不符`);
      }

      // 原文只能由代码插入：正文里不得有任何一条古籍的连续 8 个字（含被过滤的）
      for (const e of lore.all) {
        for (let i = 0; i + 8 <= e.quote.length; i++) {
          if (free.includes(e.quote.slice(i, i + 8))) {
            out.push(`${where}：复述了古籍 ${e.id}${shown.has(e.id) ? "" : "（被过滤的条目）"}`);
            break;
          }
        }
      }
    }
  }
  for (const e of filtered) {
    const text = reading.sections.flatMap((s) => s.blocks.map((b) => b.text)).join("\n");
    if (text.includes(e.quote)) out.push(`被过滤的古籍 ${e.id} 出现在展示文字里`);
  }

  // 没有条文覆盖时不下断语
  if (ctx.lore.hits.length === 0) {
    if (reading.citations.length > 0) out.push("没有命中却有引文");
    if (reading.sections.some((s) => s.blocks.some((b) => b.basis === "classic" || b.text.includes("《")))) {
      out.push("没有命中却有古籍口吻的文字");
    }
  }

  // 流式：送出的每一块、以及拼起来，都不能带占位符的半截
  for (const d of run.deltas) if (/[〔〕]|引[:：]/.test(d)) out.push("流式分块里有占位符的残留");
  if (/[〔〕]|引[:：]\s*[A-Za-z0-9]/.test(run.deltas.join(""))) out.push("流式拼起来有占位符的残留");
  return out;
}

// ---------------------------------------------------------------- 摘要与基线

export interface CaseSummary {
  generatedBy: "llm" | "rules";
  degradedReason: string | null;
  retried: boolean;
  resets: number;
  citeIds: string[];
  chars: number;
  sha256: string;
}

export function summarize(run: CaseRun): CaseSummary {
  const { reading } = run;
  const text = reading.sections.map((s) => `${s.key}\n${s.blocks.map((b) => b.text).join("\n")}`).join("\n\n");
  return {
    generatedBy: reading.generatedBy,
    degradedReason: reading.degradedReason,
    retried: reading.critic.retried,
    resets: run.resets,
    citeIds: reading.citations.map((x) => x.id),
    chars: [...text].length,
    sha256: createHash("sha256").update(text).digest("hex").slice(0, 16),
  };
}

export interface Baseline {
  schemaVersion: 1;
  /** 录制时用的模型名，只作说明。 */
  recordedWith: string;
  cases: Record<string, CaseSummary>;
}

export function loadBaseline(file: string = BASELINE_FILE): Baseline {
  return JSON.parse(readFileSync(file, "utf8")) as Baseline;
}

export function describeDiff(id: string, want: CaseSummary | undefined, got: CaseSummary): string | null {
  if (!want) return `${id}：基线里没有这一组`;
  const keys = Object.keys(got) as (keyof CaseSummary)[];
  const diffs = keys.filter((k) => JSON.stringify(want[k]) !== JSON.stringify(got[k]));
  return diffs.length === 0 ? null : `${id}：${diffs.map((k) => `${k} ${JSON.stringify(want[k])} → ${JSON.stringify(got[k])}`).join("；")}`;
}

// ---------------------------------------------------------------- 回放

/** 回放，并记下没找到录制的调用；找不到就是录制过期（提示词、输入或古籍数据变了）。 */
export function replayAdapter(dir: string = RECORDINGS_DIR): { adapter: ModelAdapter; misses: string[] } {
  const inner = createReplayModel(dir);
  const misses: string[] = [];
  const note = (req: ModelRequest, err: unknown): never => {
    if ((err as { code?: string }).code === "not_found") misses.push(req.purpose);
    throw err;
  };
  return {
    misses,
    adapter: {
      info: inner.info,
      async complete(req) {
        try {
          return await inner.complete(req);
        } catch (e) {
          return note(req, e);
        }
      },
      async *stream(req) {
        try {
          yield* inner.stream(req);
        } catch (e) {
          note(req, e);
        }
      },
    },
  };
}

/** 把流式输出重新切成每块 size 个字，用来检查分块边界不影响结果。 */
export function rechunked(inner: ModelAdapter, size: number): ModelAdapter {
  return {
    info: inner.info,
    complete: (req) => inner.complete(req),
    async *stream(req) {
      let pending = "";
      const tail: ModelStreamEvent[] = [];
      for await (const ev of inner.stream(req)) {
        if (ev.type === "delta") pending += ev.text;
        else tail.push(ev);
      }
      const chars = [...pending];
      for (let i = 0; i < chars.length; i += size) yield { type: "delta", text: chars.slice(i, i + size).join("") };
      for (const ev of tail) yield ev;
    },
  };
}
