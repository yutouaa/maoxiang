import type { DatabaseSync } from "node:sqlite";
import { isModelError, type ModelAdapter, type ModelRequest, type ModelUsage } from "@/lib/contracts";
import type { BudgetBreaker } from "./guards";
import { dayKey } from "./sqlite";

/**
 * 每日模型预算熔断：按 Asia/Shanghai 日历日累计 token（落在 SQLite，重启不丢），
 * 超过预算后 tripped 为真——解读直接走规则版、照片质检失败即关闭，次日零点自动恢复。预算为 0 表示不限。
 */
export function createSqliteBudget(db: DatabaseSync, dailyTokenBudget: number): BudgetBreaker {
  const read = db.prepare("SELECT tokens FROM usage_daily WHERE day = ?");
  const add = db.prepare(
    `INSERT INTO usage_daily (day, tokens, calls) VALUES (?, ?, 1)
     ON CONFLICT (day) DO UPDATE SET tokens = tokens + excluded.tokens, calls = calls + 1`,
  );
  return {
    tripped(now) {
      if (dailyTokenBudget <= 0) return false;
      const used = (read.get(dayKey(now)) as { tokens: number } | undefined)?.tokens ?? 0;
      return used >= dailyTokenBudget;
    },
    record(tokens, now) {
      add.run(dayKey(now), Math.max(0, Math.round(tokens)));
    },
  };
}

/** 把用量折成 token 数：优先用服务端给的总数，其次分项相加，都没有就按字数估。 */
export function tokensOf(usage: ModelUsage | null | undefined, fallbackChars: number): number {
  if (usage?.totalTokens != null) return usage.totalTokens;
  const parts = (usage?.promptTokens ?? 0) + (usage?.completionTokens ?? 0);
  if (parts > 0) return parts;
  return Math.ceil(fallbackChars / 1.5);
}

const charsOf = (req: ModelRequest): number =>
  req.messages.reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : m.content.reduce((k, p) => k + (p.type === "text" ? p.text.length : 800), 0)), 0);

/**
 * 请求多半已经在上游跑过、会算钱的失败：取消、超时、断流，以及回了话但用不了的（内容为空、不是合法 JSON）。
 * 被直接拒绝的（4xx、5xx、限流、配置不对）和连都没连上的不算：上游故障时照记，几百次失败就会把当天的预算耗光，
 * 故障过去了全站还停在规则版。
 */
const BILLED_FAILURES: ReadonlySet<string> = new Set(["aborted", "timeout", "stream_interrupted", "empty_content", "invalid_json"]);
const wasBilled = (e: unknown): boolean => isModelError(e) && (BILLED_FAILURES.has(e.code) || (e.status !== undefined && e.status < 400));

/** 没有用量、也不知道写了多少的调用：提示词按字数估，输出按这次允许的上限算，宁可多记。 */
const worstCase = (req: ModelRequest, e?: unknown): number =>
  tokensOf(null, charsOf(req)) + (req.maxOutputTokens ?? 0) + ((isModelError(e) ? e.reasoningTokens : null) ?? 0);

/**
 * 给模型适配器套一层用量计量：每次调用不管成败，结束后都把 token 数记到预算里（没花钱的失败除外）。
 * 适配器内部的重试不会逐次计入（只记最终那次的用量），所以预算是略偏低的估计，留足余量即可。
 */
export function withUsageMeter(inner: ModelAdapter, budget: BudgetBreaker, now: () => Date): ModelAdapter {
  return {
    info: inner.info,
    async complete(req) {
      if (req.signal?.aborted) return inner.complete(req); // 还没发出去就取消了：适配器自己会抛，不记
      try {
        const r = await inner.complete(req);
        budget.record(tokensOf(r.usage, charsOf(req) + r.text.length), now());
        return r;
      } catch (e) {
        if (wasBilled(e)) budget.record(worstCase(req, e), now());
        throw e;
      }
    },
    async *stream(req) {
      if (req.signal?.aborted) return yield* inner.stream(req);
      let usage: ModelUsage | null = null;
      let outChars = 0;
      let failure: unknown;
      try {
        for await (const ev of inner.stream(req)) {
          if (ev.type === "usage") usage = ev.usage;
          if (ev.type === "delta") outChars += ev.text.length;
          yield ev;
        }
      } catch (e) {
        failure = e;
        throw e;
      } finally {
        // 中途取消（调用方不再往下读，没有异常）或出错也要记：已经发出去的请求与收到的内容是花了钱的
        if (outChars > 0 || usage) budget.record(tokensOf(usage, charsOf(req) + outChars), now());
        else if (failure === undefined || wasBilled(failure)) budget.record(worstCase(req, failure), now());
      }
    },
  };
}
