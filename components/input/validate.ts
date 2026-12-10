/**
 * 输入表单的纯逻辑：三种生日模式的校验与 PetInput 组装。无 DOM、无时区依赖（今天由调用方给）。
 * 规则（任务书 T2 验收 1）：未来日期拒绝；只知年月时必须填到家日；到家日不得晚于今天。
 * PetInput 形状按任务书附录 A（T1 契约落地后以 lib/contracts 为准，见 petInput 类型）。
 */

export type Sex = "male" | "female" | "unknown";
export type BirthMode = "exact" | "year_month" | "adoption";

/** 下拉里的原始值：空串表示还没选 */
export interface DateFields {
  year: string;
  month: string;
  day: string;
}

export interface InputDraft {
  name: string;
  sex: Sex;
  mode: BirthMode;
  /** exact：出生日期（年月日）；year_month：出生年月（只用 year、month） */
  birth: DateFields;
  /** year_month：到家日；adoption：到家日（三柱都按它起盘）；exact：不用 */
  home: DateFields;
}

export const EMPTY_DATE: DateFields = { year: "", month: "", day: "" };

export const EMPTY_DRAFT: InputDraft = {
  name: "",
  sex: "unknown",
  mode: "exact",
  birth: EMPTY_DATE,
  home: EMPTY_DATE,
};

export const NAME_MAX = 12;
/** 猫的寿命远不到这个数，早于它的年份基本是选错了 */
export const MAX_AGE_YEARS = 35;

export interface Ymd {
  year: number;
  month: number;
  day: number;
}

export type PetInputPayload = {
  schemaVersion: 1;
  species: string;
  name: string;
  sex: Sex;
  birth:
    | { mode: "exact"; year: number; month: number; day: number }
    | { mode: "year_month"; year: number; month: number; adoption: Ymd }
    | { mode: "adoption"; year: number; month: number; day: number };
};

export type FieldKey = "name" | "birth" | "home";

export type ErrorCode =
  | "name_empty"
  | "name_too_long"
  | "birth_missing"
  | "birth_year_month_missing"
  | "birth_invalid"
  | "birth_future"
  | "birth_too_old"
  | "home_missing"
  | "home_invalid"
  | "home_future"
  | "home_before_birth"
  | "home_too_old";

export type ValidationResult =
  | { ok: true; input: PetInputPayload }
  | { ok: false; errors: Partial<Record<FieldKey, ErrorCode>> };

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 今天的年月日（东八区，与排盘口径一致）。now 可注入，测试用 */
export function todayInShanghai(now: Date = new Date()): Ymd {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

const cmp = (a: Ymd, b: Ymd): number => a.year - b.year || a.month - b.month || a.day - b.day;

function num(s: string): number | null {
  return /^\d+$/.test(s) ? Number(s) : null;
}

/** 名字按字符（码点）计数，首尾空白不算 */
export function nameLength(name: string): number {
  return Array.from(name.trim()).length;
}

function checkDate(
  f: DateFields,
  today: Ymd,
  codes: { missing: ErrorCode; invalid: ErrorCode; future: ErrorCode; tooOld: ErrorCode },
): { date: Ymd } | { error: ErrorCode } {
  const year = num(f.year);
  const month = num(f.month);
  const day = num(f.day);
  if (year === null || month === null || day === null) return { error: codes.missing };
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return { error: codes.invalid };
  const date = { year, month, day };
  if (cmp(date, today) > 0) return { error: codes.future };
  if (year < today.year - MAX_AGE_YEARS) return { error: codes.tooOld };
  return { date };
}

export function validateDraft(draft: InputDraft, species: string, today: Ymd): ValidationResult {
  const errors: Partial<Record<FieldKey, ErrorCode>> = {};

  const nameLen = nameLength(draft.name);
  if (nameLen === 0) errors.name = "name_empty";
  else if (nameLen > NAME_MAX) errors.name = "name_too_long";

  let birth: PetInputPayload["birth"] | null = null;

  if (draft.mode === "exact") {
    const r = checkDate(draft.birth, today, {
      missing: "birth_missing",
      invalid: "birth_invalid",
      future: "birth_future",
      tooOld: "birth_too_old",
    });
    if ("error" in r) errors.birth = r.error;
    else birth = { mode: "exact", ...r.date };
  } else if (draft.mode === "adoption") {
    const r = checkDate(draft.home, today, {
      missing: "home_missing",
      invalid: "home_invalid",
      future: "home_future",
      tooOld: "home_too_old",
    });
    if ("error" in r) errors.home = r.error;
    else birth = { mode: "adoption", ...r.date };
  } else {
    // 只知年月：出生年月 + 到家日，两者都必填
    const year = num(draft.birth.year);
    const month = num(draft.birth.month);
    let ym: { year: number; month: number } | null = null;
    if (year === null || month === null) errors.birth = "birth_year_month_missing";
    else if (year < today.year - MAX_AGE_YEARS) errors.birth = "birth_too_old";
    else if (cmp({ year, month, day: 1 }, { ...today, day: 1 }) > 0) errors.birth = "birth_future";
    else ym = { year, month };

    const h = checkDate(draft.home, today, {
      missing: "home_missing",
      invalid: "home_invalid",
      future: "home_future",
      tooOld: "home_too_old",
    });
    if ("error" in h) errors.home = h.error;
    else if (ym && cmp(h.date, { ...ym, day: 1 }) < 0) errors.home = "home_before_birth";

    if (ym && "date" in h && !errors.home) birth = { mode: "year_month", ...ym, adoption: h.date };
  }

  if (Object.keys(errors).length > 0 || !birth) return { ok: false, errors };
  return {
    ok: true,
    input: { schemaVersion: 1, species, name: draft.name.trim(), sex: draft.sex, birth },
  };
}

/** 年份下拉：今年起往前 MAX_AGE_YEARS 年 */
export function yearOptions(today: Ymd): number[] {
  const out: number[] = [];
  for (let y = today.year; y >= today.year - MAX_AGE_YEARS; y--) out.push(y);
  return out;
}

/** 某年月可选的日数；年或月没选时按 31 */
export function dayCount(year: string, month: string): number {
  const y = num(year);
  const m = num(month);
  return y !== null && m !== null && m >= 1 && m <= 12 ? daysInMonth(y, m) : 31;
}
