// 按毛色特征取值选分组：分享卡选底图、结果页选默认照片，用的是同一张表（card.json 的 silhouette.groups）。
// 浏览器里也用，不能依赖任何 Node 专属模块。

/** 按声明顺序，先命中先得；都不中返回 null */
export function matchCoat<T extends { match: readonly string[] }>(groups: readonly T[], values: readonly string[]): T | null {
  return groups.find((g) => g.match.some((kw) => values.some((v) => v.includes(kw)))) ?? null
}
