export type ChartInputErrorCode =
  | "invalid_input"
  | "invalid_date"
  | "out_of_range"
  | "future_date"
  | "adoption_in_future"
  | "adoption_before_birth";

/**
 * 输入不合法。message 是可直接展示给用户的中文。
 * 结构校验（petInputSchema）与时钟规则（checkPetInputAgainstClock）在编排层已经做过，
 * 引擎再防御一次：直接调用 computeChart 的人也拿不到一张错误的盘。
 */
export class ChartInputError extends Error {
  readonly code: ChartInputErrorCode;

  constructor(code: ChartInputErrorCode, message: string) {
    super(message);
    this.name = "ChartInputError";
    this.code = code;
  }
}
