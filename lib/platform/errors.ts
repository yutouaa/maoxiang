import { ContractError } from "@/lib/contracts";

/** 限流：带建议等待秒数，路由转成 Retry-After 头。 */
export class RateLimitedError extends ContractError {
  constructor(public readonly retryAfterSec: number) {
    super("rate_limited", "请求有点频繁，请稍后再试");
    this.name = "RateLimitedError";
  }
}

/** 同样不用 instanceof（见 isContractError）：有数值型 retryAfterSec 的 ContractError 就是限流。 */
export function retryAfterOf(e: unknown): number | null {
  const v = (e as { retryAfterSec?: unknown } | null)?.retryAfterSec;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
