import { describe, expect, it } from "vitest";
import { checkPetInputAgainstClock, petInputSchema } from "@/lib/contracts";
import { EMPTY_DATE, EMPTY_DRAFT, validateDraft, type InputDraft } from "@/components/input/validate";

// 前端校验与契约校验的一致性：
// 1. 前端放行的，契约一定放行（否则用户点了提交会被后端拒绝，是前端的缺陷）；
// 2. 契约的三条时钟规则（未来日期、到家日晚于今天、到家日早于出生月），前端都能提前拦住。
const NOW = new Date("2026-12-10T04:00:00Z"); // 东八区 2026-12-10
const TODAY = { year: 2026, month: 12, day: 10 };

const d = (year: number, month: number, day: number | "" = "") => ({ year: String(year), month: String(month), day: day === "" ? "" : String(day) });
const base: InputDraft = { ...EMPTY_DRAFT, name: "雪团", sex: "female" };

function contractAccepts(draft: InputDraft): boolean {
  const mine = validateDraft(draft, "cat", TODAY);
  if (!mine.ok) throw new Error("only call when mine accepts");
  return petInputSchema.safeParse(mine.input).success && checkPetInputAgainstClock(mine.input, NOW).length === 0;
}

describe("前端放行的输入，契约一定放行", () => {
  const drafts: InputDraft[] = [];
  for (const y of [2025, 2026]) {
    for (const m of [1, 2, 6, 11, 12]) {
      for (const day of [1, 15, 28, 30, 31]) {
        drafts.push({ ...base, mode: "exact", birth: d(y, m, day) });
        drafts.push({ ...base, mode: "adoption", home: d(y, m, day) });
        drafts.push({ ...base, mode: "year_month", birth: d(2025, m), home: d(y, m, day) });
      }
    }
  }
  it(`${drafts.length} 个草稿：只要前端 ok，契约 schema 与时钟规则都通过`, () => {
    let accepted = 0;
    for (const draft of drafts) {
      if (validateDraft(draft, "cat", TODAY).ok) {
        accepted++;
        expect(contractAccepts(draft), JSON.stringify(draft)).toBe(true);
      }
    }
    expect(accepted).toBeGreaterThan(50);
  });
});

describe("契约的时钟规则，前端都拦得住", () => {
  const rejectedByMine = (draft: InputDraft) => !validateDraft(draft, "cat", TODAY).ok;
  it("明天的出生日期、下个月的出生年月", () => {
    expect(rejectedByMine({ ...base, mode: "exact", birth: d(2026, 12, 11) })).toBe(true);
    expect(rejectedByMine({ ...base, mode: "year_month", birth: d(2027, 1), home: d(2026, 12, 1) })).toBe(true);
  });
  it("到家日晚于今天", () => {
    expect(rejectedByMine({ ...base, mode: "adoption", home: d(2026, 12, 11) })).toBe(true);
    expect(rejectedByMine({ ...base, mode: "year_month", birth: d(2026, 6), home: d(2026, 12, 11) })).toBe(true);
  });
  it("到家日早于出生月", () => {
    expect(rejectedByMine({ ...base, mode: "year_month", birth: d(2025, 6), home: d(2025, 5, 31) })).toBe(true);
    expect(rejectedByMine({ ...base, mode: "year_month", birth: d(2025, 6), home: d(2025, 6, 1) })).toBe(false);
  });
  it("没填到家日（只知年月）", () => {
    expect(rejectedByMine({ ...base, mode: "year_month", birth: d(2025, 6), home: EMPTY_DATE })).toBe(true);
  });
});
