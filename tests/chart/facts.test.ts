import { describe, expect, it } from "vitest";
import { fixedClock } from "../../lib/contracts";
import { compute } from "./helpers";
import { countElements, describeDayMaster, seasonStateOf, splitGanzhi, tenGodOf } from "../../lib/chart/facts";
import { STEMS, gz, nayinByTable, tenGodByTable } from "./oracle";

/**
 * 20 例手算表：给定年、月、日三柱，逐项写出手算结果。
 * 手算口径：
 *   五行：甲乙木 丙丁火 戊己土 庚辛金 壬癸水；子亥水 寅卯木 巳午火 申酉金 辰戌丑未土。六个字各计一次。
 *   十神（相对日干）：同我者比肩（同性）劫财（异性）；我生者食神、伤官；我克者偏财、正财；
 *     克我者七杀、正官；生我者偏印、正印。同性取前者，异性取后者。
 *   旺相休囚死（月支本气）：同月令五行旺；月令所生相；生月令者休；克月令者囚；月令所克死。
 */
interface HandCase {
  pillars: [string, string, string]; // 年 月 日
  elements: { 木: number; 火: number; 土: number; 金: number; 水: number };
  dayMaster: { element: string; yinYang: "yin" | "yang"; seasonState: string };
  yearTenGod: string;
  monthTenGod: string;
  nayin: [string, string, string];
}

const HAND: HandCase[] = [
  { pillars: ["甲辰", "丙寅", "戊午"], elements: { 木: 2, 火: 2, 土: 2, 金: 0, 水: 0 }, dayMaster: { element: "土", yinYang: "yang", seasonState: "死" }, yearTenGod: "七杀", monthTenGod: "偏印", nayin: ["覆灯火", "炉中火", "天上火"] },
  { pillars: ["癸卯", "乙丑", "戊戌"], elements: { 木: 2, 火: 0, 土: 3, 金: 0, 水: 1 }, dayMaster: { element: "土", yinYang: "yang", seasonState: "旺" }, yearTenGod: "正财", monthTenGod: "正官", nayin: ["金箔金", "海中金", "平地木"] },
  { pillars: ["丙午", "庚子", "戊午"], elements: { 木: 0, 火: 3, 土: 1, 金: 1, 水: 1 }, dayMaster: { element: "土", yinYang: "yang", seasonState: "囚" }, yearTenGod: "偏印", monthTenGod: "食神", nayin: ["天河水", "壁上土", "天上火"] },
  { pillars: ["乙巳", "己卯", "辛酉"], elements: { 木: 2, 火: 1, 土: 1, 金: 2, 水: 0 }, dayMaster: { element: "金", yinYang: "yin", seasonState: "囚" }, yearTenGod: "偏财", monthTenGod: "偏印", nayin: ["覆灯火", "城头土", "石榴木"] },
  { pillars: ["丁亥", "壬寅", "甲子"], elements: { 木: 2, 火: 1, 土: 0, 金: 0, 水: 3 }, dayMaster: { element: "木", yinYang: "yang", seasonState: "旺" }, yearTenGod: "伤官", monthTenGod: "偏印", nayin: ["屋上土", "金箔金", "海中金"] },
  { pillars: ["己丑", "丙子", "庚午"], elements: { 木: 0, 火: 2, 土: 2, 金: 1, 水: 1 }, dayMaster: { element: "金", yinYang: "yang", seasonState: "休" }, yearTenGod: "正印", monthTenGod: "七杀", nayin: ["霹雳火", "涧下水", "路旁土"] },
  { pillars: ["庚辰", "戊寅", "乙未"], elements: { 木: 2, 火: 0, 土: 3, 金: 1, 水: 0 }, dayMaster: { element: "木", yinYang: "yin", seasonState: "旺" }, yearTenGod: "正官", monthTenGod: "正财", nayin: ["白蜡金", "城头土", "沙中金"] },
  { pillars: ["壬申", "己酉", "丁卯"], elements: { 木: 1, 火: 1, 土: 1, 金: 2, 水: 1 }, dayMaster: { element: "火", yinYang: "yin", seasonState: "囚" }, yearTenGod: "正官", monthTenGod: "食神", nayin: ["剑锋金", "大驿土", "炉中火"] },
  { pillars: ["甲午", "戊辰", "癸亥"], elements: { 木: 1, 火: 1, 土: 2, 金: 0, 水: 2 }, dayMaster: { element: "水", yinYang: "yin", seasonState: "死" }, yearTenGod: "伤官", monthTenGod: "正官", nayin: ["沙中金", "大林木", "大海水"] },
  { pillars: ["辛未", "乙未", "己巳"], elements: { 木: 1, 火: 1, 土: 3, 金: 1, 水: 0 }, dayMaster: { element: "土", yinYang: "yin", seasonState: "旺" }, yearTenGod: "食神", monthTenGod: "七杀", nayin: ["路旁土", "沙中金", "大林木"] },
  { pillars: ["丙申", "癸巳", "壬戌"], elements: { 木: 0, 火: 2, 土: 1, 金: 1, 水: 2 }, dayMaster: { element: "水", yinYang: "yang", seasonState: "囚" }, yearTenGod: "偏财", monthTenGod: "劫财", nayin: ["山下火", "长流水", "大海水"] },
  { pillars: ["丁酉", "辛亥", "丙寅"], elements: { 木: 1, 火: 2, 土: 0, 金: 2, 水: 1 }, dayMaster: { element: "火", yinYang: "yang", seasonState: "死" }, yearTenGod: "劫财", monthTenGod: "正财", nayin: ["山下火", "钗钏金", "炉中火"] },
  { pillars: ["戊戌", "乙卯", "丙辰"], elements: { 木: 2, 火: 1, 土: 3, 金: 0, 水: 0 }, dayMaster: { element: "火", yinYang: "yang", seasonState: "相" }, yearTenGod: "食神", monthTenGod: "正印", nayin: ["平地木", "大溪水", "沙中土"] },
  { pillars: ["乙亥", "壬午", "己未"], elements: { 木: 1, 火: 1, 土: 2, 金: 0, 水: 2 }, dayMaster: { element: "土", yinYang: "yin", seasonState: "相" }, yearTenGod: "七杀", monthTenGod: "正财", nayin: ["山头火", "杨柳木", "天上火"] },
  { pillars: ["戊子", "丙辰", "辛卯"], elements: { 木: 1, 火: 1, 土: 2, 金: 1, 水: 1 }, dayMaster: { element: "金", yinYang: "yin", seasonState: "相" }, yearTenGod: "正印", monthTenGod: "正官", nayin: ["霹雳火", "沙中土", "松柏木"] },
  { pillars: ["己亥", "甲申", "癸巳"], elements: { 木: 1, 火: 1, 土: 1, 金: 1, 水: 2 }, dayMaster: { element: "水", yinYang: "yin", seasonState: "相" }, yearTenGod: "七杀", monthTenGod: "伤官", nayin: ["平地木", "泉中水", "长流水"] },
  { pillars: ["乙卯", "壬子", "乙亥"], elements: { 木: 3, 火: 0, 土: 0, 金: 0, 水: 3 }, dayMaster: { element: "木", yinYang: "yin", seasonState: "相" }, yearTenGod: "比肩", monthTenGod: "正印", nayin: ["大溪水", "桑柘木", "山头火"] },
  { pillars: ["乙卯", "己卯", "壬子"], elements: { 木: 3, 火: 0, 土: 1, 金: 0, 水: 2 }, dayMaster: { element: "水", yinYang: "yang", seasonState: "休" }, yearTenGod: "伤官", monthTenGod: "正官", nayin: ["大溪水", "城头土", "桑柘木"] },
  { pillars: ["庚午", "壬午", "甲寅"], elements: { 木: 2, 火: 2, 土: 0, 金: 1, 水: 1 }, dayMaster: { element: "木", yinYang: "yang", seasonState: "休" }, yearTenGod: "七杀", monthTenGod: "偏印", nayin: ["路旁土", "杨柳木", "大溪水"] },
  { pillars: ["乙酉", "戊戌", "丁未"], elements: { 木: 1, 火: 1, 土: 3, 金: 1, 水: 0 }, dayMaster: { element: "火", yinYang: "yin", seasonState: "休" }, yearTenGod: "偏印", monthTenGod: "伤官", nayin: ["泉中水", "平地木", "天河水"] },
];

describe("T3-2 盘面事实：20 例手算表", () => {
  it("手算表共 20 例，覆盖十神、五种旺衰、阴阳两种日主", () => {
    expect(HAND).toHaveLength(20);
    expect(new Set(HAND.flatMap((c) => [c.yearTenGod, c.monthTenGod])).size).toBe(10);
    expect(new Set(HAND.map((c) => c.dayMaster.seasonState))).toEqual(new Set(["旺", "相", "休", "囚", "死"]));
    expect(new Set(HAND.map((c) => c.dayMaster.yinYang))).toEqual(new Set(["yin", "yang"]));
  });

  HAND.forEach((c, i) => {
    const [y, m, d] = c.pillars;
    it(`第 ${i + 1} 例：${y} ${m} ${d}`, () => {
      expect(countElements(c.pillars)).toEqual(c.elements);
      const dm = describeDayMaster(d, m);
      expect(dm).toMatchObject({ stem: d.slice(0, 1), ...c.dayMaster });
      const dayStem = d.slice(0, 1);
      expect(tenGodOf(dayStem, y.slice(0, 1))).toBe(c.yearTenGod);
      expect(tenGodOf(dayStem, m.slice(0, 1))).toBe(c.monthTenGod);
      expect([y, m, d].map((g) => splitGanzhi(g).nayin)).toEqual(c.nayin);
    });
  });
});

describe("T3-2 与独立手工表对照", () => {
  it("十神：10 个日主 × 10 个天干共 100 格，与独立的相生相克算法一致", () => {
    for (const day of STEMS) {
      for (const other of STEMS) {
        expect(tenGodOf(day, other), `${day}→${other}`).toBe(tenGodByTable(day, other));
      }
    }
  });

  it("纳音：六十甲子逐个与纳音表一致", () => {
    let n = 0;
    for (let i = 0; i < 60; i++) {
      const g = gz(i, i);
      expect(splitGanzhi(g).nayin, g).toBe(nayinByTable(g));
      n++;
    }
    expect(n).toBe(60);
  });

  it("旺相休囚死：五个日主五行 × 十二个月支共 60 格，按「月令五行」列表核对", () => {
    // 月令五行 → [旺, 相, 休, 囚, 死] 对应的日主五行
    const wheel: Record<string, string[]> = {
      木: ["木", "火", "水", "金", "土"],
      火: ["火", "土", "木", "水", "金"],
      土: ["土", "金", "火", "木", "水"],
      金: ["金", "水", "土", "火", "木"],
      水: ["水", "木", "金", "土", "火"],
    };
    const monthElement: Record<string, string> = {
      子: "水", 丑: "土", 寅: "木", 卯: "木", 辰: "土", 巳: "火",
      午: "火", 未: "土", 申: "金", 酉: "金", 戌: "土", 亥: "水",
    };
    const names = ["旺", "相", "休", "囚", "死"];
    let n = 0;
    for (const [branch, el] of Object.entries(monthElement)) {
      for (const day of ["木", "火", "土", "金", "水"] as const) {
        const idx = wheel[el]!.indexOf(day);
        expect(seasonStateOf(day, branch), `${day} 在 ${branch} 月`).toBe(names[idx]);
        n++;
      }
    }
    expect(n).toBe(60);
  });

  it("五行分布：任意三柱总数恒为 6，五个键齐全", () => {
    for (let i = 0; i < 60; i += 7) {
      const c = countElements([gz(i, i), gz(i + 3, i + 3), gz(i + 8, i + 8)]);
      expect(Object.keys(c)).toEqual(["木", "火", "土", "金", "水"]);
      expect(Object.values(c).reduce((a, b) => a + b, 0)).toBe(6);
    }
  });
});

describe("T3-2 完整命盘里的盘面事实", () => {
  const clock = fixedClock("2026-12-10T09:58:10Z");

  it("2024-02-03（癸卯 乙丑 丁酉）：日主丁火，丑月为土旺，火生土故为休", () => {
    const c = compute({ species: "testsp", birth: { mode: "exact", year: 2024, month: 2, day: 3 } }, clock);
    expect(c.dayMaster).toEqual({ stem: "丁", element: "火", yinYang: "yin", seasonState: "休" });
    expect(c.pillars.year.tenGod).toBe("七杀");
    expect(c.pillars.month.tenGod).toBe("偏印");
    expect(c.pillars.day.tenGod).toBeNull();
    expect(c.pillars.day.nayin).toBe("山下火");
    expect(c.elements).toEqual({ 木: 2, 火: 1, 土: 1, 金: 1, 水: 1 });
  });

  it("每个柱的五行、纳音字段与 facts 一致", () => {
    const c = compute({ species: "testsp", birth: { mode: "exact", year: 2026, month: 5, day: 20 } }, clock);
    for (const k of ["year", "month", "day"] as const) {
      const p = c.pillars[k];
      const parts = splitGanzhi(p.ganzhi);
      expect(p).toMatchObject({ stem: parts.stem, branch: parts.branch, stemElement: parts.stemElement, branchElement: parts.branchElement, nayin: parts.nayin });
    }
    const total = Object.values(c.elements).reduce((a, b) => a + b, 0);
    expect(total).toBe(6);
  });
});
