// 读取并校验 species/<id>/card.json 及其剪影资源。物种一律经注册表取（getSpeciesPack），
// 未知物种抛 UnknownSpeciesError；资源路径由 pack.resolve 拒绝越出物种目录。
// 本文件只在服务端使用（lib/species 仅限服务端）。
import { readFileSync } from 'node:fs'
import { getSpeciesPack } from '@/lib/species'
import { matchCoat } from './coat'
import { CardThemeSchema, type CardTheme, type SilhouetteGroup } from './types'

export interface LoadedTheme {
  theme: CardTheme
  silhouetteSvg: string
}

const cache = new Map<string, LoadedTheme>()

export async function loadTheme(species: string): Promise<LoadedTheme> {
  const hit = cache.get(species)
  if (hit) return hit
  const pack = getSpeciesPack(species)
  if (!pack.parts.card) throw new Error(`物种 ${pack.id} 没有分享卡主题（缺 card.json）`)
  const theme = pack.readJson('card.json', CardThemeSchema)
  if (!(theme.silhouette.defaultGroup in theme.silhouette.groups)) {
    throw new Error(`card.json 的 silhouette.defaultGroup「${theme.silhouette.defaultGroup}」不在 groups 里`)
  }
  const loaded = { theme, silhouetteSvg: readFileSync(pack.resolve(theme.silhouette.asset), 'utf8') }
  cache.set(species, loaded)
  return loaded
}

export function resetThemeCacheForTest() {
  cache.clear()
}

/** 按毛色特征取值选剪影分组：按声明顺序，先命中先得；都不中用默认组。 */
export function pickCoatGroup(theme: CardTheme, coatValues: readonly string[]): string {
  const groups = Object.entries(theme.silhouette.groups).map(([key, { match }]) => ({ key, match }))
  return matchCoat(groups, coatValues)?.key ?? theme.silhouette.defaultGroup
}

/** 把剪影 SVG 里的占位符换成分组颜色，输出 data URI。 */
export function silhouetteDataUri(svg: string, group: SilhouetteGroup): string {
  const filled = svg
    .replaceAll('{{fill}}', group.fill)
    .replaceAll('{{accent}}', group.accent)
    .replaceAll('{{patch1}}', group.patch1 ?? group.fill)
    .replaceAll('{{patch2}}', group.patch2 ?? group.fill)
    .replaceAll('{{stripes}}', group.pattern === 'stripes' ? '1' : '0')
    .replaceAll('{{patches}}', group.pattern === 'patches' ? '1' : '0')
  return `data:image/svg+xml;utf8,${encodeURIComponent(filled)}`
}
