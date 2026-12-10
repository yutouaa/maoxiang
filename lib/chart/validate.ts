import { SolarDay } from "tyme4ts";
import type { ShanghaiDateTime } from "./clock";
import { ChartInputError } from "./errors";
import { MIN_YEAR } from "./tables";
import type { Birth, YmdDate } from "./types";

function isInt(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n);
}

function checkYear(year: number, label: string, today: ShanghaiDateTime): void {
  if (year < MIN_YEAR) {
    throw new ChartInputError("out_of_range", `${label}不能早于 ${MIN_YEAR} 年。`);
  }
  if (year > today.year) {
    throw new ChartInputError("future_date", `${label}不能晚于今天。`);
  }
}

function checkYmd(d: YmdDate, label: string, today: ShanghaiDateTime): void {
  if (!isInt(d.year) || !isInt(d.month) || !isInt(d.day)) {
    throw new ChartInputError("invalid_input", `${label}必须是整数的年、月、日。`);
  }
  checkYear(d.year, label, today);
  try {
    SolarDay.validate(d.year, d.month, d.day);
  } catch {
    throw new ChartInputError("invalid_date", `${label}不是一个真实存在的日期。`);
  }
  if (compareYmd(d, today) > 0) {
    throw new ChartInputError("future_date", `${label}不能晚于今天。`);
  }
}

export function compareYmd(a: YmdDate, b: YmdDate): number {
  return a.year - b.year || a.month - b.month || a.day - b.day;
}

/** 校验生日输入；today 为北京时间的今天。不合法时抛出 ChartInputError（中文消息）。 */
export function validateBirth(birth: Birth, today: ShanghaiDateTime): void {
  if (birth === null || typeof birth !== "object") {
    throw new ChartInputError("invalid_input", "缺少生日信息。");
  }
  switch (birth.mode) {
    case "exact":
      checkYmd(birth, "出生日期", today);
      return;
    case "adoption":
      checkYmd(birth, "到家日", today);
      return;
    case "year_month": {
      if (!isInt(birth.year) || !isInt(birth.month)) {
        throw new ChartInputError("invalid_input", "出生年月必须是整数。");
      }
      checkYear(birth.year, "出生年月", today);
      if (birth.month < 1 || birth.month > 12) {
        throw new ChartInputError("invalid_date", "出生月份必须在 1 到 12 之间。");
      }
      if (birth.year === today.year && birth.month > today.month) {
        throw new ChartInputError("future_date", "出生年月不能晚于本月。");
      }
      if (birth.adoption === null || typeof birth.adoption !== "object") {
        throw new ChartInputError("invalid_input", "只知出生年月时，必须填写到家日。");
      }
      checkYmd(birth.adoption, "到家日", today);
      const before =
        birth.adoption.year < birth.year ||
        (birth.adoption.year === birth.year && birth.adoption.month < birth.month);
      if (before) {
        throw new ChartInputError("adoption_before_birth", "到家日不能早于出生年月。");
      }
      return;
    }
    default:
      throw new ChartInputError("invalid_input", "不支持的生日模式。");
  }
}
