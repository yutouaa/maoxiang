import { checkPetInputAgainstClock, isValidCalendarDay } from "../contracts";
import { ChartInputError } from "./errors";
import { MIN_YEAR } from "./tables";
import type { PetInput, YmdDate } from "./types";

function isInt(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n);
}

function checkYmd(d: YmdDate, label: string): void {
  if (d === null || typeof d !== "object" || !isInt(d.year) || !isInt(d.month) || !isInt(d.day)) {
    throw new ChartInputError("invalid_input", `${label}必须是整数的年、月、日。`);
  }
  if (d.year < MIN_YEAR) {
    throw new ChartInputError("out_of_range", `${label}不能早于 ${MIN_YEAR} 年。`);
  }
  if (!isValidCalendarDay(d.year, d.month, d.day)) {
    throw new ChartInputError("invalid_date", `${label}不是一个真实存在的日期。`);
  }
}

/**
 * 校验输入：先查结构与日历，再按契约的时钟规则（今天取北京时间）查未来日期与到家日。
 * 时钟规则直接用 `checkPetInputAgainstClock`，不在引擎里再写一份。
 */
export function validatePetInput(input: PetInput, now: Date): void {
  if (input === null || typeof input !== "object" || typeof input.species !== "string" || input.species === "") {
    throw new ChartInputError("invalid_input", "缺少物种信息。");
  }
  const birth = input.birth;
  if (birth === null || typeof birth !== "object") {
    throw new ChartInputError("invalid_input", "缺少生日信息。");
  }
  switch (birth.mode) {
    case "exact":
      checkYmd(birth, "出生日期");
      break;
    case "adoption":
      checkYmd(birth, "到家日");
      break;
    case "year_month": {
      if (!isInt(birth.year) || !isInt(birth.month)) {
        throw new ChartInputError("invalid_input", "出生年月必须是整数。");
      }
      if (birth.year < MIN_YEAR) {
        throw new ChartInputError("out_of_range", `出生年月不能早于 ${MIN_YEAR} 年。`);
      }
      if (birth.month < 1 || birth.month > 12) {
        throw new ChartInputError("invalid_date", "出生月份必须在 1 到 12 之间。");
      }
      if (birth.adoption === null || typeof birth.adoption !== "object") {
        throw new ChartInputError("invalid_input", "只知出生年月时，必须填写到家日。");
      }
      checkYmd(birth.adoption, "到家日");
      break;
    }
    default:
      throw new ChartInputError("invalid_input", "不支持的生日模式。");
  }
  const [issue] = checkPetInputAgainstClock(input, now);
  if (issue) throw new ChartInputError(issue.code, issue.message);
}
