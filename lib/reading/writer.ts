// 解读写作器：把盘面、特征与命中的古籍条文，交给文本模型分节措辞，校验通过后流式送出；
// 模型出错、超时、校验不过时重试一次，再不行就整篇降级到规则版。
//
// 约定（契约 lib/contracts 的 ReadingWriter）：
// - 事件序列：( delta | reset )* → [ degraded ] → reading。lore 与 done 由编排层补；
// - 不抛业务异常，任何失败都以 degraded + 规则版 reading 结束；
// - 所有模型调用经 ModelAdapter（OpenAI 兼容），本文件不接触密钥与网络。
//
// 并发与顺序：各节互不依赖，同时发出请求；第一节（总评）边写边送，其余节写完、校验过再按顺序送。
// 第一节边写边送时，已经送出的文字在后面被校验推翻，就发 reset 让客户端清空，再重试。

import {
  ModelError,
  checkReadingInvariants,
  isModelError,
  readingSchema,
  type DegradeReason,
  type ModelAdapter,
  type ModelRequest,
  type ReadingContext,
  type ReadingEvent,
  type ReadingJSON,
  type ReadingWriter,
} from "../contracts";
import type { Clock } from "../contracts";
import { describeHits, loadLoreMatcher, type LoreMatcherDeps } from "../lore";
import { assembleSection, type AssembledSection } from "./citations";
import { narratedHits } from "./facts";
import { composeSection, planReading, type ComposeDeps, type ReadingPlan, type SectionPrompt } from "./compose";
import type { Critic, CriticInput } from "./critic";
import { partialBoundary, violationStrings } from "./critic";
import { loadCritic, loadCriticConfig, loadPhrases, loadPrompts } from "./load";
import { buildBareRules, buildRulesReading, type RulesReading } from "./rules";
import type { PromptSet } from "./prompts";
import type { CitationSource, ReadingInputs, ReadingSectionKey, Tone } from "./types";

export interface WriterOptions {
  tone: Tone;
  temperature: number;
  /** 重试时的温度，低一点更守规矩。 */
  retryTemperature: number;
  /** 推理开关，见 ModelRequest.reasoning。写这类短文本不需要推理，默认关，更快。 */
  reasoning: "none" | "default" | undefined;
  /** 单次模型调用的超时。 */
  callTimeoutMs: number;
  /** 整篇解读的总时限，超了就降级（原因 timeout）。 */
  totalTimeoutMs: number;
  /** 每一节最多调几次（含第一次）。契约要求「重试一次」，所以是 2。 */
  maxAttempts: number;
  /** 整篇最多调几次模型，超了降级（原因 budget）。 */
  maxModelCalls: number;
  /** 估可见输出 token 的系数：字数 × 它。适配器会另加推理预算。 */
  tokensPerChar: number;
  /** 第一节边写边送。关掉就全部写完再送（评测与回放更好比对）。 */
  liveFront: boolean;
}

export const DEFAULT_WRITER_OPTIONS: WriterOptions = {
  tone: "classical",
  temperature: 0.7,
  retryTemperature: 0.4,
  reasoning: "none",
  callTimeoutMs: 30_000,
  totalTimeoutMs: 60_000,
  maxAttempts: 2,
  maxModelCalls: 8,
  tokensPerChar: 2.2,
  liveFront: true,
};

export interface ReadingWriterDeps {
  model: ModelAdapter;
  /** 目前用不到：流年流月已经在盘面里，不需要再取当前时间。保留是为了与编排层的注入约定一致。 */
  clock?: Clock;
  /** 数据根目录（含 species/），默认当前工作目录。 */
  root?: string;
  options?: Partial<WriterOptions>;
}

type Failure = { reason: DegradeReason; violations: string[] };

type AttemptResult =
  | { ok: true; raw: string; assembled: AssembledSection }
  | { ok: false; reason: DegradeReason; retryable: boolean; violations: string[] };

type SectionOutcome =
  | { kind: "ok"; key: ReadingSectionKey; assembled: AssembledSection }
  | { kind: "fail"; failure: Failure }
  | { kind: "stopped" };

interface Prepared {
  inputs: ReadingInputs;
  plan: ReadingPlan;
  compose: ComposeDeps;
  critic: Critic;
  prompts: PromptSet;
  tail: number;
}

const RULES_MODEL = { provider: "rules", name: "rules" } as const;

function markerOf(ctx: ReadingContext, id: string): string | null {
  return ctx.lore.hits.find((h) => h.entryId === id)?.citation.marker ?? null;
}

function toCitations(ctx: ReadingContext, list: readonly CitationSource[]): ReadingJSON["citations"] {
  const seen = new Set<string>();
  const out: ReadingJSON["citations"] = [];
  for (const c of list) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    out.push({ id: c.id, quote: c.quote, book: c.book, layer: c.layer, marker: markerOf(ctx, c.id) });
  }
  return out;
}

function classify(err: unknown): { reason: DegradeReason; retryable: boolean } {
  // 不用 instanceof：生产构建里同一个模块可能被打进多个 chunk，类不再是同一个（契约文档里有说明）
  if (isModelError(err)) {
    if (err.code === "timeout") return { reason: "timeout", retryable: true };
    if (err.code === "aborted") return { reason: "timeout", retryable: false };
    if (err.code === "config" || err.code === "not_found") return { reason: "model_error", retryable: false };
    return { reason: "model_error", retryable: true };
  }
  return { reason: "model_error", retryable: true };
}

export function createReadingWriter(deps: ReadingWriterDeps): ReadingWriter {
  const opts: WriterOptions = { ...DEFAULT_WRITER_OPTIONS, ...deps.options };
  const dataDeps: LoreMatcherDeps = { root: deps.root };

  /** 装好这个物种的数据，整理成提示词与校验要用的输入。物种数据不全时返回 null。 */
  function prepare(ctx: ReadingContext): Prepared | null {
    try {
      const species = ctx.species;
      const matcher = loadLoreMatcher(species, { root: deps.root });
      const prompts = loadPrompts(species, deps.root);
      const compose: ComposeDeps = {
        prompts,
        phrases: loadPhrases(species, deps.root),
        faces: { vocab: matcher.vocab, minConfidence: matcher.model.config.minConfidence },
      };
      const inputs: ReadingInputs = {
        pet: { name: ctx.input.name, sex: ctx.input.sex },
        chart: ctx.chart,
        features: (ctx.features?.features ?? []).map((f) => ({
          feature: f.feature,
          value: f.value,
          confidence: f.confidence,
          source: f.source,
        })),
        hits: narratedHits(describeHits(species, ctx.lore.hits, ctx.features, dataDeps)),
        tone: opts.tone,
      };
      return {
        inputs,
        plan: planReading(inputs, compose),
        compose,
        critic: loadCritic(species, deps.root),
        prompts,
        tail: loadCriticConfig(species, deps.root).limits.partialTail,
      };
    } catch {
      return null;
    }
  }

  function rulesReading(
    ctx: ReadingContext,
    prep: Prepared | null,
    reason: DegradeReason,
    extra: { retried: boolean; violations: string[] },
  ): ReadingJSON {
    let built: RulesReading;
    let promptVersion = "rules-v1";
    try {
      if (!prep) throw new Error("没有物种数据");
      built = buildRulesReading(prep.inputs, prep.plan, prep.compose);
      promptVersion = prep.prompts.rules.promptVersion;
    } catch {
      built = buildBareRules(minimalInputs(ctx));
    }
    return {
      schemaVersion: 1,
      species: ctx.species,
      generatedBy: "rules",
      degradedReason: reason,
      sections: built.sections.map((s) => ({ key: s.key, title: s.title, blocks: s.blocks })),
      citations: toCitations(ctx, built.citations),
      critic:
        reason === "critic"
          ? { passed: false, retried: true, violations: extra.violations }
          : { passed: true, retried: extra.retried, violations: [] },
      model: { ...RULES_MODEL, promptVersion },
    };
  }

  function minimalInputs(ctx: ReadingContext): ReadingInputs {
    return {
      pet: { name: ctx.input.name, sex: ctx.input.sex },
      chart: ctx.chart,
      features: [],
      hits: [],
    };
  }

  return {
    async *write(ctx: ReadingContext): AsyncGenerator<ReadingEvent> {
      const prep = prepare(ctx);

      // 当天预算已用尽（编排层传 rulesOnly）、物种数据不全、调用方已取消：不调模型，直接规则版。
      const forced: DegradeReason | undefined = ctx.rulesOnly ?? (prep ? undefined : "model_error");
      if (forced || ctx.signal?.aborted) {
        const reason = forced ?? "timeout";
        yield { type: "degraded", data: { reason, fallback: "rules" } };
        yield { type: "reading", data: rulesReading(ctx, prep, reason, { retried: false, violations: [] }) };
        return;
      }
      const p = prep as Prepared;

      // ---- 共享状态：所有节共用一个取消开关、一个计数器 ----
      const ac = new AbortController();
      const state = {
        failure: null as Failure | null,
        retried: false,
        retryViolations: [] as string[],
        calls: 0,
        cancelledByCaller: false,
      };
      const onCallerAbort = () => {
        state.cancelledByCaller = true;
        state.failure ??= { reason: "timeout", violations: [] };
        ac.abort();
      };
      ctx.signal?.addEventListener("abort", onCallerAbort, { once: true });
      const deadline = setTimeout(() => {
        state.failure ??= { reason: "timeout", violations: [] };
        ac.abort();
      }, opts.totalTimeoutMs);

      // 适配器不一定及时响应取消：每次等模型都同时等取消信号，取消了立刻往下走。
      const abortedP = new Promise<never>((_, reject) => {
        ac.signal.addEventListener("abort", () => reject(new ModelError("aborted", "已取消")), { once: true });
      });
      abortedP.catch(() => undefined);
      const raceAbort = <T,>(p: Promise<T>): Promise<T> => {
        p.catch(() => undefined);
        return Promise.race([p, abortedP]);
      };

      const fail = (f: Failure) => {
        state.failure ??= f;
        ac.abort();
      };
      const used = new Set<string>();

      const sectionPrompts = p.plan.sections.map((key) => composeSection(key, p.inputs, p.plan, p.compose));

      const request = (sp: SectionPrompt, attempt: number, feedback: string[]): ModelRequest => {
        const messages = sp.messages.map((m) => ({ ...m }));
        if (feedback.length > 0) {
          const last = messages[messages.length - 1];
          messages[messages.length - 1] = {
            ...last,
            content: `${last.content}\n\n【上一稿的问题】${feedback.join("；")}。请改正后重写这一节，严格遵守全部规则。`,
          };
        }
        return {
          purpose: `reading.${sp.key}`,
          messages,
          maxOutputTokens: Math.ceil(sp.chars * opts.tokensPerChar) + 120,
          temperature: attempt === 0 ? opts.temperature : opts.retryTemperature,
          timeoutMs: opts.callTimeoutMs,
          signal: ac.signal,
          ...(opts.reasoning ? { reasoning: opts.reasoning } : {}),
        };
      };

      const criticInput = (sp: SectionPrompt, text: string, partial = false): CriticInput => ({
        key: sp.key,
        text,
        chars: sp.chars,
        inputs: p.inputs,
        plan: p.plan,
        allowed: sp.material.allowed,
        used,
        partial,
      });

      /** 把一次生成的原始文字过一遍校验，通过就拼成块。 */
      const judge = (sp: SectionPrompt, raw: string, finish: string | null): AttemptResult => {
        if (finish === "length") {
          return { ok: false, reason: "critic", retryable: true, violations: ["truncated：输出被截断"] };
        }
        const verdict = p.critic.check(criticInput(sp, raw));
        if (!verdict.passed) {
          return { ok: false, reason: "critic", retryable: true, violations: violationStrings(verdict) };
        }
        return { ok: true, raw, assembled: assembleSection(raw, sp.material.allowed, new Set(used)) };
      };

      /** 一次不送出的调用（非流式）。 */
      const attemptBuffered = async (sp: SectionPrompt, attempt: number, feedback: string[]): Promise<AttemptResult> => {
        try {
          const r = await raceAbort(deps.model.complete(request(sp, attempt, feedback)));
          return judge(sp, r.text, r.finishReason);
        } catch (err) {
          const c = classify(err);
          return { ok: false, reason: c.reason, retryable: c.retryable, violations: [] };
        }
      };

      /** 一节的完整流程：第一次，失败后带着问题重试一次。 */
      const runSection = async (sp: SectionPrompt, startAttempt: number, feedback: string[]): Promise<SectionOutcome> => {
        let fb = feedback;
        for (let attempt = startAttempt; attempt < opts.maxAttempts; attempt++) {
          if (state.failure) return { kind: "stopped" };
          if (state.calls >= opts.maxModelCalls) {
            fail({ reason: "budget", violations: [] });
            return { kind: "stopped" };
          }
          state.calls += 1;
          const r = await attemptBuffered(sp, attempt, fb);
          if (r.ok) {
            for (const id of r.assembled.citations.map((c) => c.id)) used.add(id);
            return { kind: "ok", key: sp.key, assembled: r.assembled };
          }
          if (state.failure) return { kind: "stopped" };
          state.retried = true;
          state.retryViolations = r.violations;
          fb = r.violations.map((v) => v.replace(/^[a-z_]+：/, ""));
          if (!r.retryable || attempt + 1 >= opts.maxAttempts) {
            const f = { reason: r.reason, violations: r.violations };
            fail(f);
            return { kind: "fail", failure: f };
          }
        }
        return { kind: "stopped" };
      };

      const delta = (key: ReadingSectionKey, text: string): ReadingEvent => ({ type: "delta", data: { sectionKey: key, text } });

      /** 一节写完、校验过之后，把文字按段送出去。 */
      function* emitSection(key: ReadingSectionKey, assembled: AssembledSection): Generator<ReadingEvent> {
        for (const [i, b] of assembled.blocks.entries()) yield delta(key, i === 0 ? b.text : `\n\n${b.text}`);
      }

      let reading: ReadingJSON;
      try {
        // 第一节之外的各节同时开跑
        const [front, ...rest] = sectionPrompts;
        const tasks = rest.map((sp) => runSection(sp, 0, []));

        // ---- 第一节：能边写边送就边写边送 ----
        let frontOutcome: SectionOutcome | null = null;
        let emittedAny = false;
        const liveOk = opts.liveFront && front.material.allowed.size === 0;
        if (liveOk && !state.failure) {
          if (state.calls >= opts.maxModelCalls) {
            fail({ reason: "budget", violations: [] });
          } else {
            state.calls += 1;
            let raw = "";
            let emitted = 0;
            let finish: string | null = null;
            let live: AttemptResult | null = null;
            const local = new AbortController();
            const relay = () => local.abort();
            ac.signal.addEventListener("abort", relay, { once: true });
            try {
              const req = { ...request(front, 0, []), signal: local.signal };
              const it = deps.model.stream(req)[Symbol.asyncIterator]();
              try {
                for (;;) {
                  const step = await raceAbort(it.next());
                  if (step.done || state.failure) break;
                  const ev = step.value;
                  if (ev.type === "finish") finish = ev.finishReason;
                  if (ev.type !== "delta") continue;
                  raw += ev.text;
                  const part = p.critic.check(criticInput(front, raw, true));
                  if (!part.passed) {
                    local.abort();
                    live = { ok: false, reason: "critic", retryable: true, violations: violationStrings(part) };
                    break;
                  }
                  // 末尾几个字还没查过，先不送
                  const safe = partialBoundary(raw, p.tail);
                  if (safe > emitted) {
                    const chars = [...raw];
                    yield delta(front.key, chars.slice(emitted, safe).join(""));
                    emitted = safe;
                    emittedAny = true;
                  }
                }
              } finally {
                void Promise.resolve(it.return?.()).catch(() => undefined);
              }
              if (!live && !state.failure) {
                live = judge(front, raw, finish);
                if (live.ok) {
                  const chars = [...raw];
                  if (chars.length > emitted) {
                    yield delta(front.key, chars.slice(emitted).join(""));
                    emittedAny = true;
                  }
                }
              }
            } catch (err) {
              const c = classify(err);
              live = { ok: false, reason: c.reason, retryable: c.retryable, violations: [] };
            } finally {
              ac.signal.removeEventListener("abort", relay);
            }
            if (live?.ok) {
              for (const id of live.assembled.citations.map((c) => c.id)) used.add(id);
              frontOutcome = { kind: "ok", key: front.key, assembled: live.assembled };
            } else if (live && !state.failure) {
              state.retried = true;
              state.retryViolations = live.violations;
              if (emittedAny) {
                yield { type: "reset", data: { reason: live.reason === "critic" ? "critic_retry" : "model_retry" } };
                emittedAny = false;
              }
              if (live.retryable && opts.maxAttempts > 1) {
                const fb = live.violations.map((v) => v.replace(/^[a-z_]+：/, ""));
                frontOutcome = await runSection(front, 1, fb);
              } else {
                const f = { reason: live.reason, violations: live.violations };
                fail(f);
                frontOutcome = { kind: "fail", failure: f };
              }
            }
          }
        } else if (!state.failure) {
          frontOutcome = await runSection(front, 0, []);
        }

        if (!frontOutcome || frontOutcome.kind !== "ok") {
          throw state.failure ?? { reason: "model_error", violations: [] };
        }
        const outcomes: SectionOutcome[] = [frontOutcome];
        if (!emittedAny) yield* emitSection(front.key, frontOutcome.assembled);

        // ---- 其余各节：按顺序等、按顺序送 ----
        for (let i = 0; i < tasks.length; i++) {
          const outcome = await tasks[i];
          if (outcome.kind !== "ok") throw state.failure ?? { reason: "model_error", violations: [] };
          outcomes.push(outcome);
          yield* emitSection(outcome.key, outcome.assembled);
        }
        if (state.failure) throw state.failure;

        // ---- 拼成最终解读，再过一遍契约与引文不变式 ----
        const sections = outcomes.map((o, i) => {
          const oc = o as Extract<SectionOutcome, { kind: "ok" }>;
          return {
            key: oc.key,
            title: sectionPrompts[i].title,
            blocks: oc.assembled.blocks.map((b) => ({ text: b.text, basis: b.basis, citeIds: b.citeIds })),
          };
        });
        const candidate: ReadingJSON = {
          schemaVersion: 1,
          species: ctx.species,
          generatedBy: "llm",
          degradedReason: null,
          sections,
          citations: toCitations(
            ctx,
            outcomes.flatMap((o) => (o as Extract<SectionOutcome, { kind: "ok" }>).assembled.citations),
          ),
          critic: { passed: true, retried: state.retried, violations: state.retried ? state.retryViolations : [] },
          model: { provider: deps.model.info.provider, name: deps.model.info.model, promptVersion: p.prompts.promptVersion },
        };
        const parsed = readingSchema.safeParse(candidate);
        const problems = parsed.success ? checkReadingInvariants(parsed.data) : parsed.error.issues.map((i) => i.message);
        if (problems.length > 0) throw { reason: "critic", violations: problems.map((m) => `invariant：${m}`) } satisfies Failure;
        reading = parsed.success ? parsed.data : candidate;
      } catch (err) {
        const f: Failure = isFailure(err) ? err : { reason: "model_error", violations: [] };
        const reason = state.cancelledByCaller ? "timeout" : f.reason;
        ac.abort();
        yield { type: "degraded", data: { reason, fallback: "rules" } };
        yield {
          type: "reading",
          data: rulesReading(ctx, prep, reason, { retried: state.retried, violations: f.violations }),
        };
        return;
      } finally {
        clearTimeout(deadline);
        ctx.signal?.removeEventListener("abort", onCallerAbort);
        ac.abort();
      }
      yield { type: "reading", data: reading };
    },
  };
}

function isFailure(x: unknown): x is Failure {
  return typeof x === "object" && x !== null && "reason" in x && "violations" in x;
}
