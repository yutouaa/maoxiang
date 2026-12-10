export type ChartInputErrorCode =
  | "invalid_input"
  | "invalid_date"
  | "out_of_range"
  | "future_date"
  | "adoption_before_birth";

/** 输入不合法。message 是可直接展示给用户的中文。 */
export class ChartInputError extends Error {
  readonly code: ChartInputErrorCode;

  constructor(code: ChartInputErrorCode, message: string) {
    super(message);
    this.name = "ChartInputError";
    this.code = code;
  }
}
