// 出图用的底图（lib/card/art/*.jpg，由 scripts/art/card.mjs 拼好、随仓库走）。与物种无关，不含任何文字。
import { promises as fs } from 'node:fs'
import path from 'node:path'

const FILES = { card: 'card-bg.jpg', scene: 'card-scene.jpg', brand: 'brand-bg.jpg' } as const
export type CardArtName = keyof typeof FILES

const cache = new Map<CardArtName, Promise<string>>()

/** 读成 data URI；读一次后缓存在进程里 */
export function loadCardArt(name: CardArtName): Promise<string> {
  let hit = cache.get(name)
  if (!hit) {
    hit = fs
      .readFile(path.join(process.cwd(), 'lib', 'card', 'art', FILES[name]))
      .then((b) => `data:image/jpeg;base64,${b.toString('base64')}`)
      .catch((e: unknown) => {
        cache.delete(name) // 失败不缓存
        throw e
      })
    cache.set(name, hit)
  }
  return hit
}
