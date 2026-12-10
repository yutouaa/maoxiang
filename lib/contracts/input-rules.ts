import type { PetInput } from "./pet";

/** 与时钟有关的输入规则：未来日期拒绝、只知年月时到家日不得早于出生月、到家日不得晚于今天。 */

export interface InputIssue {
  code: "future_date" | "adoption_before_birth" | "adoption_in_future";
  path: string;
  message: string;
}

export interface YmdDate {
  year: number;
  month: number;
  day: number;
}

/** Asia/Shanghai 的今天（与服务器所在时区无关）。 */
export function todayInShanghai(now: Date): YmdDate {
  const shifted = new Date(now.getTime() + 8 * 3600 * 1000);
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() };
}

function ymdKey(d: YmdDate): number {
  return d.year * 10000 + d.month * 100 + d.day;
}

/** 返回规则问题列表；空数组表示通过。结构校验（petInputSchema）要先通过。 */
export function checkPetInputAgainstClock(input: PetInput, now: Date): InputIssue[] {
  const today = todayInShanghai(now);
  const issues: InputIssue[] = [];
  const b = input.birth;

  if (b.mode === "exact") {
    if (ymdKey(b) > ymdKey(today)) {
      issues.push({ code: "future_date", path: "birth", message: "生日不能晚于今天" });
    }
  } else if (b.mode === "adoption") {
    if (ymdKey(b) > ymdKey(today)) {
      issues.push({ code: "adoption_in_future", path: "birth", message: "到家日不能晚于今天" });
    }
  } else {
    const birthMonthKey = b.year * 100 + b.month;
    if (birthMonthKey > today.year * 100 + today.month) {
      issues.push({ code: "future_date", path: "birth", message: "出生年月不能晚于本月" });
    }
    if (ymdKey(b.adoption) > ymdKey(today)) {
      issues.push({ code: "adoption_in_future", path: "birth.adoption", message: "到家日不能晚于今天" });
    }
    if (ymdKey(b.adoption) < b.year * 10000 + b.month * 100 + 1) {
      issues.push({ code: "adoption_before_birth", path: "birth.adoption", message: "到家日不能早于出生的月份" });
    }
  }
  return issues;
}
