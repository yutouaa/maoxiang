// 家庭座次：按座次题打分排名。同分时按五行生克排，再按日柱和编号，规则固定，与传入顺序无关。
import { generates, overcomes } from "./elements";
import type { HepanData, HepanPet, Seat } from "./types";

// 和契约里的顺序一致（单元测试核对）；不直接引契约，免得浏览器首包带上 zod
export const STEM_CYCLE: readonly string[] = [..."甲乙丙丁戊己庚辛壬癸"];
export const BRANCH_CYCLE: readonly string[] = [..."子丑寅卯辰巳午未申酉戌亥"];

export const MIN_SEATS = 2;
export const MAX_SEATS = 5;

export interface SeatEntry extends HepanPet {
  /** 座次题的答案，0 是第一个选项 */
  answers: readonly (0 | 1)[];
}

/** 日柱在六十甲子里的序号。 */
function cycleIndex(pet: HepanPet): number {
  const { stem, branch } = pet.chart.pillars.day;
  const s = STEM_CYCLE.indexOf(stem);
  const b = BRANCH_CYCLE.indexOf(branch);
  return (6 * s - 5 * b + 60) % 60;
}

/** 在同分的几只里：克得过的越多越靠前，其次被生的越多越靠前。 */
function standing(pet: SeatEntry, group: readonly SeatEntry[]): [number, number] {
  const me = pet.chart.dayMaster.element;
  let control = 0;
  let fed = 0;
  for (const other of group) {
    if (other === pet) continue;
    const it = other.chart.dayMaster.element;
    control += Number(overcomes(me, it)) - Number(overcomes(it, me));
    fed += Number(generates(it, me)) - Number(generates(me, it));
  }
  return [control, fed];
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function rankSeats(data: HepanData, entries: readonly SeatEntry[]): Seat[] {
  if (entries.length < MIN_SEATS || entries.length > MAX_SEATS) throw new Error(`座次要 ${MIN_SEATS} 到 ${MAX_SEATS} 只`);
  const scored = entries.map((pet) => {
    if (pet.answers.length !== data.seats.questions.length) throw new Error("座次题没答完");
    return { pet, score: pet.answers.filter((a) => a === 0).length };
  });
  const ranked = scored
    .map((row) => ({ ...row, standing: standing(row.pet, scored.filter((o) => o.score === row.score).map((o) => o.pet)) }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.standing[0] - a.standing[0] ||
        b.standing[1] - a.standing[1] ||
        cycleIndex(a.pet) - cycleIndex(b.pet) ||
        // 最后按编号：名字在出图时会滤掉画不出的字，拿名字比会让页面和图排得不一样
        byText(a.pet.id, b.pet.id),
    );
  const { first, last, middle } = data.seats.titles;
  return ranked.map(({ pet, score }, i) => ({
    id: pet.id,
    name: pet.name,
    score,
    title: i === 0 ? first : i === ranked.length - 1 ? last : middle[i - 1],
  }));
}
