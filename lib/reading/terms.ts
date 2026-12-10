// 八字盘面里的技术名词全集（与物种无关）。
// 后置校验用它们做「全集」：文字里出现了全集里的词，就必须出现在本次盘面事实里。

export const STEMS = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"] as const;
export const BRANCHES = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"] as const;
export const ELEMENTS = ["木", "火", "土", "金", "水"] as const;
export const TEN_GODS = ["比肩", "劫财", "食神", "伤官", "偏财", "正财", "七杀", "正官", "偏印", "正印"] as const;
export const RELATION_TYPES = ["冲", "合", "刑", "害", "破"] as const;
export const SEASON_STATES = ["旺", "相", "休", "囚", "死"] as const;

/** 六十甲子，按顺序。 */
export const SIXTY_GANZHI: readonly string[] = Array.from(
  { length: 60 },
  (_, i) => `${STEMS[i % 10]}${BRANCHES[i % 12]}`,
);

/** 六十甲子纳音三十名。「沙中金」有「砂中金」的写法，两种都认。 */
export const NAYIN: readonly string[] = [
  "海中金", "炉中火", "大林木", "路旁土", "剑锋金", "山头火", "涧下水", "城头土", "白蜡金", "杨柳木",
  "井泉水", "屋上土", "霹雳火", "松柏木", "长流水", "沙中金", "砂中金", "山下火", "平地木", "壁上土",
  "金箔金", "覆灯火", "天河水", "大驿土", "钗钏金", "桑柘木", "大溪水", "沙中土", "天上火", "石榴木", "大海水",
];

/** 干支两字写法：从文字里找出所有「天干＋地支」的组合（不要求是六十甲子里的合法组合，合法性另查）。 */
export function findGanzhiPairs(text: string): string[] {
  const found: string[] = [];
  const stems = new Set<string>(STEMS);
  const branches = new Set<string>(BRANCHES);
  const chars = [...text];
  for (let i = 0; i + 1 < chars.length; i++) {
    if (stems.has(chars[i]) && branches.has(chars[i + 1])) found.push(chars[i] + chars[i + 1]);
  }
  return found;
}
