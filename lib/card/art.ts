// 出图用的底图，由 scripts/art/card.mjs 拼好、随仓库走，都不含文字。
// lib/card/art/*.jpg 与物种无关；species/<id>/assets/card/<毛色分组>.jpg 是照片窗口里默认的画。
import { existsSync, promises as fs } from 'node:fs'
import path from 'node:path'
import { getSpeciesPack } from '@/lib/species'

const FILES = { card: 'card-bg.jpg', og: 'og-bg.jpg', scene: 'card-scene.jpg', brand: 'brand-bg.jpg', certificate: 'cert-bg.jpg', seats: 'seats-bg.jpg' } as const
export type CardArtName = keyof typeof FILES

const cache = new Map<string, Promise<string>>()

/** 读成 data URI；读一次后缓存在进程里 */
function load(file: string): Promise<string> {
  let hit = cache.get(file)
  if (!hit) {
    hit = fs
      .readFile(/*turbopackIgnore: true*/ file)
      .then((b) => `data:image/jpeg;base64,${b.toString('base64')}`)
      .catch((e: unknown) => {
        cache.delete(file) // 失败不缓存
        throw e
      })
    cache.set(file, hit)
  }
  return hit
}

export const loadCardArt = (name: CardArtName): Promise<string> => load(path.join(process.cwd(), 'lib', 'card', 'art', FILES[name]))

/** 照片窗口里默认的画：这一毛色的真实照片坐在花丛前。物种没有备这组图时返回 null，由调用方退回空画加剪影 */
export async function loadCoatScene(species: string, coatGroup: string): Promise<string | null> {
  const file = getSpeciesPack(species).resolve('assets', 'card', `${coatGroup}.jpg`)
  return existsSync(/*turbopackIgnore: true*/ file) ? load(file) : null
}
