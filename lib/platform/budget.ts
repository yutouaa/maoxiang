import type { DatabaseSync } from "node:sqlite";
import type { ModelAdapter, ModelRequest, ModelUsage } from "@/lib/contracts";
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
 * 给模型适配器套一层用量计量：每次调用结束后把 token 数记到预算里。
 * 适配器内部的重试不会逐次计入（只记最终那次的用量），所以预算是略偏低的估计，留足余量即可。
 */
export function withUsageMeter(inner: ModelAdapter, budget: BudgetBreaker, now: () => Date): ModelAdapter {
  return {
    info: inner.info,
    async complete(req) {
      const r = await inner.complete(req);
      budget.record(tokensOf(r.usage, charsOf(req) + r.text.length), now());
      return r;
    },
    async *stream(req) {
      let usage: ModelUsage | null = null;
      let outChars = 0;
      try {
        for await (const ev of inner.stream(req)) {
          if (ev.type === "usage") usage = ev.usage;
          if (ev.type === "delta") outChars += ev.text.length;
          yield ev;
        }
      } finally {
        // 中途取消或出错也要记：已经发出去的请求与收到的内容是花了钱的（没有 usage 时按字数估）
        if (outChars > 0 || usage) budget.record(tokensOf(usage, charsOf(req) + outChars), now());
      }
    },
  };
}
