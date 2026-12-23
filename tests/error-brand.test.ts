import { describe, expect, it } from "vitest";
import { ContractError, ModelError, isContractError, isModelError } from "@/lib/contracts";
import { CreditError, isCreditError } from "@/lib/credits/errors";
import { errorResponse } from "@/lib/platform/http";
import { RateLimitedError } from "@/lib/platform/errors";
import { toModelError } from "@/lib/platform/model/errors";

/**
 * 生产构建会把同一个模块打进多个 chunk，同名的类变成「不是同一个类」，instanceof 失灵
 * （曾让所有契约错误变成 500，只有走真实 HTTP 的 e2e 才发现）。这里用「长得一样但不是同一个类」的对象模拟它。
 */
class OtherCopyOfContractError extends Error {
  readonly isContractError = true as const;
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
class OtherCopyOfRateLimited extends OtherCopyOfContractError {
  constructor(public readonly retryAfterSec: number) {
    super("rate_limited", "请稍后再试");
  }
}
class OtherCopyOfModelError extends Error {
  readonly isModelError = true as const;
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

describe("跨 chunk 的错误类判断（不依赖 instanceof）", () => {
  it("isContractError：认品牌与 code，不认普通错误与只有 code 的对象", () => {
    expect(isContractError(new ContractError("not_found", "x"))).toBe(true);
    expect(isContractError(new OtherCopyOfContractError("not_found", "x"))).toBe(true);
    expect(isContractError(new Error("x"))).toBe(false);
    expect(isContractError({ code: "not_found" })).toBe(false);
    expect(isContractError(null)).toBe(false);
    expect(isContractError("x")).toBe(false);
  });

  it("errorResponse：另一份类的契约错误仍按错误码映射状态", async () => {
    for (const [code, status] of [["invalid_input", 400], ["not_found", 404], ["forbidden", 403], ["conflict", 409], ["internal", 500]] as const) {
      const res = errorResponse(new OtherCopyOfContractError(code, "中文提示"));
      expect(res.status).toBe(status);
      expect((await res.json()).error).toEqual({ code, message: "中文提示" });
    }
  });

  it("errorResponse：另一份类的限流错误仍带 Retry-After；未知异常是 500 且不泄露内部信息", async () => {
    const limited = errorResponse(new OtherCopyOfRateLimited(7.2));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("8");
    expect(errorResponse(new RateLimitedError(3)).headers.get("retry-after")).toBe("3");

    const unknown = errorResponse(new Error("内部细节 /srv/secret"));
    expect(unknown.status).toBe(500);
    expect(JSON.stringify(await unknown.json())).not.toContain("secret");
  });

  it("isCreditError：另一份类的点数不足也是 402，不会变成 500", async () => {
    const other = Object.assign(new Error("点数不够"), { isCreditError: true, code: "insufficient_credits", status: 402, balance: 3 });
    expect([other, new CreditError(3)].map(isCreditError)).toEqual([true, true]);
    expect([new Error("x"), null, { code: "insufficient_credits" }].map(isCreditError)).toEqual([false, false, false]);
    const res = errorResponse(other);
    expect(res.status).toBe(402);
    expect((await res.json()).error).toEqual({ code: "insufficient_credits", message: "点数不够" });
  });

  it("isModelError 与 toModelError：另一份类的模型错误原样保留", () => {
    const other = new OtherCopyOfModelError("timeout", "慢");
    expect(isModelError(other)).toBe(true);
    expect(isModelError(new ModelError("timeout", "慢"))).toBe(true);
    expect(isModelError(new Error("x"))).toBe(false);
    expect(toModelError(other)).toBe(other as unknown as ModelError);
    expect(toModelError(new Error("断网")).code).toBe("http_error");
  });
});
