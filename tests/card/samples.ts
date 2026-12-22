import type { CardModel } from '../../lib/card/types'

const pillars = (g: [string, string, string], el: [string, string][]): CardModel['pillars'] =>
  (['year', 'month', 'day'] as const).map((key, i) => ({
    key,
    label: ['年柱', '月柱', '日柱'][i],
    ganzhi: g[i],
    stemElement: el[i][0] as CardModel['pillars'][number]['stemElement'],
    branchElement: el[i][1] as CardModel['pillars'][number]['branchElement'],
  }))

export const LONGEST_QUOTE =
  '黄香铁侍诏云：《清异录》载：唐琼花公主，自总角养二猫，雌雄各一，白者名衔花朵，而乌者惟白尾而已，公主呼为麝香騟妲己'

export function sample(over: Partial<CardModel> = {}): CardModel {
  return {
    species: 'cat',
    id: 'abc123xyz',
    name: '橘子',
    fateTitle: '大林木命',
    pillars: pillars(['甲辰', '乙丑', '丙午'], [['木', '土'], ['木', '土'], ['火', '火']]),
    title: null,
    quote: { text: '一种三足猫，人家得此主富乐', cite: '《猫苑》· 引书' },
    coatGroup: 'orange',
    shareUrl: 'http://localhost:3000/cat/r/abc123xyz',
    ...over,
  }
}

/** 三组毛色（外加默认组）的基线样例，覆盖短名、长名、最长引文 */
export const BASELINE: Record<string, CardModel> = {
  orange: sample({ title: '金丝', quote: { text: '汉按：纯黄为金丝，宜母猫', cite: '《猫苑》· 黄汉按语' } }),
  black: sample({ name: '黑糖团子今日', title: '银枪拖铁瓶', coatGroup: 'black', fateTitle: '海中金命', quote: { text: LONGEST_QUOTE, cite: '《猫苑》· 引书' } }),
  white: sample({ name: '十二个字的猫名字也不溢出', coatGroup: 'white', fateTitle: '涧下水命', quote: { text: '猫公三足，主翁富乐', cite: '《猫乘》· 相猫经原文' } }),
  calico: sample({ name: '三花', coatGroup: 'calico', fateTitle: '天上火命', quote: null }),
  tabby: sample({ name: 'Mimi 小狸', coatGroup: 'tabby', fateTitle: '城头土命' }),
}

/** 出图体积上限。画里是真实照片与绢本，无损压缩下来就是这个量级；减色能压到 600 KB，但会丢掉眼睛的蓝色 */
export const MAX_BYTES = { card: 1700 * 1024, og: 900 * 1024 }
