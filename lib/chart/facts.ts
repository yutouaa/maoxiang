/**
 * T3-2：盘面事实。输入是干支字符串，输出是五行、十神、纳音、旺相休囚死。
 * 与日历无关，所以可以用手算表直接验证。
 */
import { Element as TymeElement, EarthBranch, HeavenStem, SixtyCycle, YinYang } from "tyme4ts";
import { BRANCHES, ELEMENTS, STEMS, TEN_GODS } from "../contracts";
import type { Branch, DayMaster, Element, SeasonState, Stem, TenGod } from "./types";

/** tyme4ts 返回的名称必须落在契约的枚举里；落不进去就是别名，直接报错而不是悄悄放行。 */
function inList<T extends string>(list: readonly T[], value: string, what: string): T {
  const hit = list.find((x) => x === value);
  if (hit === undefined) throw new Error(`tyme4ts 返回了契约之外的${what}：${value}`);
  return hit;
}

function asElement(e: TymeElement): Element {
  return inList(ELEMENTS, e.getName(), "五行");
}

export interface StemBranch {
  stem: Stem;
  branch: Branch;
  stemElement: Element;
  branchElement: Element;
  nayin: string;
}

export function splitGanzhi(ganzhi: string): StemBranch {
  const cycle = SixtyCycle.fromName(ganzhi);
  const stem = cycle.getHeavenStem();
  const branch = cycle.getEarthBranch();
  return {
    stem: inList(STEMS, stem.getName(), "天干"),
    branch: inList(BRANCHES, branch.getName(), "地支"),
    stemElement: asElement(stem.getElement()),
    branchElement: asElement(branch.getElement()),
    nayin: cycle.getSound().getName(),
  };
}

/** 某天干相对日主的十神（tyme4ts 的叫法：七杀即偏官）。 */
export function tenGodOf(dayStem: string, otherStem: string): TenGod {
  const name = HeavenStem.fromName(dayStem).getTenStar(HeavenStem.fromName(otherStem)).getName();
  return inList(TEN_GODS, name, "十神");
}

/** 三柱六个字（三天干三地支）的五行计数，五个键齐全，总和为 6。 */
export function countElements(ganzhis: readonly string[]): Record<Element, number> {
  const counts: Record<Element, number> = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 };
  for (const g of ganzhis) {
    const { stemElement, branchElement } = splitGanzhi(g);
    counts[stemElement] += 1;
    counts[branchElement] += 1;
  }
  return counts;
}

/**
 * 日主五行在月令中的旺相休囚死。月令五行取月支本气：
 * 寅卯木、巳午火、申酉金、亥子水，辰戌丑未一律按土。
 *   同月令五行 旺；月令所生 相；生月令者 休；克月令者 囚；月令所克 死。
 */
export function seasonStateOf(dayElement: Element, monthBranch: string): SeasonState {
  const month = EarthBranch.fromName(monthBranch).getElement();
  const day = TymeElement.fromName(dayElement);
  if (day.equals(month)) return "旺";
  if (month.getReinforce().equals(day)) return "相";
  if (day.getReinforce().equals(month)) return "休";
  if (day.getRestrain().equals(month)) return "囚";
  return "死";
}

export function describeDayMaster(dayGanzhi: string, monthGanzhi: string): DayMaster {
  const day = splitGanzhi(dayGanzhi);
  const month = splitGanzhi(monthGanzhi);
  const yin = HeavenStem.fromName(day.stem).getYinYang() === YinYang.YANG ? "yang" : "yin";
  return {
    stem: day.stem,
    element: day.stemElement,
    yinYang: yin,
    seasonState: seasonStateOf(day.stemElement, month.branch),
  };
}
