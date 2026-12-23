import { READING_COST } from "./rules";

/**
 * 点数不够。message 原样写进「点数不够了」弹框里。响应体与其他接口同形（{ error: { code, message } }），HTTP 402；码与账号接口的错误一样不进 lib/contracts。
 * 不用 instanceof 判断（打包后同一个类可能有多份），用 isCreditError，与 isContractError 同理。
 */
export const INSUFFICIENT_CREDITS = "insufficient_credits";

export class CreditError extends Error {
  /** 品牌标记，见文件头。 */
  readonly isCreditError = true as const;
  readonly code = INSUFFICIENT_CREDITS;
  readonly status = 402;
  constructor(public readonly balance: number) {
    super(`解读一次用 ${READING_COST} 点，现在还有 ${balance} 点。`);
    this.name = "CreditError";
  }
}

export function isCreditError(e: unknown): e is CreditError {
  return typeof e === "object" && e !== null && (e as { isCreditError?: unknown }).isCreditError === true;
}
