import { ContractError } from "@/lib/contracts";

/** 限流：带建议等待秒数，路由转成 Retry-After 头。 */
export class RateLimitedError extends ContractError {
  constructor(public readonly retryAfterSec: number) {
    super("rate_limited", "请求有点频繁，请稍后再试");
    this.name = "RateLimitedError";
  }
}
