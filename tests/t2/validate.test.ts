import { describe, expect, it } from "vitest";
import {
  EMPTY_DATE,
  EMPTY_DRAFT,
  dayCount,
  nameLength,
  todayInShanghai,
  validateDraft,
  yearOptions,
  type InputDraft,
} from "@/components/input/validate";

const TODAY = { year: 2026, month: 12, day: 10 };
const draft = (patch: Partial<InputDraft>): InputDraft => ({ ...EMPTY_DRAFT, name: "雪团", ...patch });
const d = (year: string, month: string, day: string) => ({ year, month, day });

describe("今天按东八区算", () => {
  it("UTC 的 12-09 17:00 在东八区已是 12-10", () => {
    expect(todayInShanghai(new Date("2026-12-09T17:00:00Z"))).toEqual({ year: 2026, month: 12, day: 10 });
  });
  it("UTC 的 12-09 15:59 在东八区仍是 12-09", () => {
    expect(todayInShanghai(new Date("2026-12-09T15:59:00Z"))).toEqual({ year: 2026, month: 12, day: 9 });
  });
});

describe("猫名", () => {
  it("空名字拒绝，首尾空白不算字", () => {
    const r = validateDraft(draft({ name: "   ", birth: d("2024", "5", "1") }), "x", TODAY);
    expect(r).toMatchObject({ ok: false, errors: { name: "name_empty" } });
  });
  it("12 字可以，13 字拒绝（按字符计，不按 UTF-16 单元）", () => {
    expect(nameLength("一二三四五六七八九十甲乙")).toBe(12);
    expect(nameLength("𠮷".repeat(12))).toBe(12);
    const ok = validateDraft(draft({ name: "一二三四五六七八九十甲乙", birth: d("2024", "5", "1") }), "x", TODAY);
    expect(ok.ok).toBe(true);
    const bad = validateDraft(draft({ name: "一二三四五六七八九十甲乙丙", birth: d("2024", "5", "1") }), "x", TODAY);
    expect(bad).toMatchObject({ ok: false, errors: { name: "name_too_long" } });
  });
});

describe("精确日期", () => {
  it("合法日期通过，并带上 schemaVersion 与物种", () => {
    const r = validateDraft(draft({ mode: "exact", sex: "female", birth: d("2024", "2", "29") }), "x", TODAY);
    expect(r).toEqual({
      ok: true,
      input: { schemaVersion: 1, species: "x", name: "雪团", sex: "female", birth: { mode: "exact", year: 2024, month: 2, day: 29 } },
    });
  });
  it("未来日期拒绝（含明天），今天通过", () => {
    expect(validateDraft(draft({ birth: d("2026", "12", "11") }), "x", TODAY)).toMatchObject({ errors: { birth: "birth_future" } });
    expect(validateDraft(draft({ birth: d("2027", "1", "1") }), "x", TODAY)).toMatchObject({ errors: { birth: "birth_future" } });
    expect(validateDraft(draft({ birth: d("2026", "12", "10") }), "x", TODAY).ok).toBe(true);
  });
  it("不存在的日期拒绝（平年 2 月 29、4 月 31）", () => {
    expect(validateDraft(draft({ birth: d("2025", "2", "29") }), "x", TODAY)).toMatchObject({ errors: { birth: "birth_invalid" } });
    expect(validateDraft(draft({ birth: d("2025", "4", "31") }), "x", TODAY)).toMatchObject({ errors: { birth: "birth_invalid" } });
  });
  it("没选全拒绝；太久远拒绝", () => {
    expect(validateDraft(draft({ birth: d("2024", "", "") }), "x", TODAY)).toMatchObject({ errors: { birth: "birth_missing" } });
    expect(validateDraft(draft({ birth: d("1980", "1", "1") }), "x", TODAY)).toMatchObject({ errors: { birth: "birth_too_old" } });
  });
});

describe("只知年月 + 到家日", () => {
  const base = { mode: "year_month" as const };
  it("必须填到家日", () => {
    const r = validateDraft(draft({ ...base, birth: d("2024", "5", ""), home: EMPTY_DATE }), "x", TODAY);
    expect(r).toMatchObject({ ok: false, errors: { home: "home_missing" } });
  });
  it("到家日不得晚于今天", () => {
    const r = validateDraft(draft({ ...base, birth: d("2024", "5", ""), home: d("2026", "12", "11") }), "x", TODAY);
    expect(r).toMatchObject({ errors: { home: "home_future" } });
  });
  it("到家日不得早于出生年月", () => {
    const r = validateDraft(draft({ ...base, birth: d("2024", "5", ""), home: d("2024", "4", "30") }), "x", TODAY);
    expect(r).toMatchObject({ errors: { home: "home_before_birth" } });
  });
  it("出生当月到家（5 月 1 日）可以", () => {
    const r = validateDraft(draft({ ...base, birth: d("2024", "5", ""), home: d("2024", "5", "1") }), "x", TODAY);
    expect(r).toEqual({
      ok: true,
      input: {
        schemaVersion: 1,
        species: "x",
        name: "雪团",
        sex: "unknown",
        birth: { mode: "year_month", year: 2024, month: 5, adoption: { year: 2024, month: 5, day: 1 } },
      },
    });
  });
  it("出生年月不能是未来月；当月可以", () => {
    expect(validateDraft(draft({ ...base, birth: d("2027", "1", ""), home: d("2026", "12", "1") }), "x", TODAY)).toMatchObject({
      errors: { birth: "birth_future" },
    });
    expect(validateDraft(draft({ ...base, birth: d("2026", "12", ""), home: d("2026", "12", "5") }), "x", TODAY).ok).toBe(true);
  });
  it("出生年月没选全", () => {
    expect(validateDraft(draft({ ...base, birth: d("", "", ""), home: d("2025", "1", "1") }), "x", TODAY)).toMatchObject({
      errors: { birth: "birth_year_month_missing" },
    });
  });
});

describe("只知到家日", () => {
  it("到家日必填、不得晚于今天", () => {
    expect(validateDraft(draft({ mode: "adoption" }), "x", TODAY)).toMatchObject({ errors: { home: "home_missing" } });
    expect(validateDraft(draft({ mode: "adoption", home: d("2026", "12", "11") }), "x", TODAY)).toMatchObject({
      errors: { home: "home_future" },
    });
  });
  it("通过时输出 adoption 模式", () => {
    const r = validateDraft(draft({ mode: "adoption", home: d("2025", "3", "8") }), "x", TODAY);
    expect(r).toMatchObject({ ok: true, input: { birth: { mode: "adoption", year: 2025, month: 3, day: 8 } } });
  });
  it("切模式后遗留在别的模式里的数据不影响结果", () => {
    const r = validateDraft(draft({ mode: "adoption", birth: d("2099", "1", "1"), home: d("2025", "3", "8") }), "x", TODAY);
    expect(r.ok).toBe(true);
  });
});

describe("下拉选项", () => {
  it("年份从今年往前 35 年", () => {
    const ys = yearOptions(TODAY);
    expect(ys[0]).toBe(2026);
    expect(ys.at(-1)).toBe(1991);
  });
  it("日数随年月变化，没选时按 31", () => {
    expect(dayCount("2024", "2")).toBe(29);
    expect(dayCount("2025", "2")).toBe(28);
    expect(dayCount("2025", "4")).toBe(30);
    expect(dayCount("", "2")).toBe(31);
  });
});
