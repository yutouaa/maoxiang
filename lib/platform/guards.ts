/**
 * 请求准入与成本控制的接口。编排层只依赖这两个接口；真实实现（SQLite 计数、预算熔断）在 T1-4，
 * 这里给不限流的空实现，供单元测试与未配置时使用。
 */

export type AdmitKind = "create" | "photo" | "reading";

export interface AdmitContext {
  /** 请求方标识（已哈希的 IP 摘要），只用于计数，不进日志原文。 */
  client: string;
}

export type Admission = { ok: true; release(): void } | { ok: false; retryAfterSec: number };

export interface RequestGuard {
  /** 通过则返回 release，请求结束（含流结束、取消）时必须调用；不通过给出建议的等待秒数。 */
  admit(kind: AdmitKind, ctx: AdmitContext): Admission;
}

export interface BudgetBreaker {
  /** 今日模型用量是否已超预算：超了之后解读直接走规则版，照片质检失败即关闭。 */
  tripped(now: Date): boolean;
  /** 记一次模型用量（token 数）；未知用量传 0。 */
  record(tokens: number, now: Date): void;
}

export const openGuard: RequestGuard = { admit: () => ({ ok: true, release() {} }) };
export const openBudget: BudgetBreaker = { tripped: () => false, record() {} };
