'use client'
// “上传的猫换进画面里”的公共入口：首页、结果页、分享卡、认定书都用这三个函数。见 docs/pet-cutout.md。
import { useCallback, useSyncExternalStore } from 'react'
import { drop, save, snapshot, subscribe, type PetCutout } from './store'

export type { PetCutout } from './store'

/** 本机存着的那张；没有、还没读出来、服务端渲染时都是 null。 */
export function usePetCutout(species: string): PetCutout | null {
  const sub = useCallback((f: () => void) => subscribe(species, f), [species])
  return useSyncExternalStore(
    sub,
    () => snapshot(species),
    () => null,
  )
}

/** 每个物种只认最后一次操作：处理慢的旧照片不能盖掉后选的，也不能把删掉的又存回来。 */
const latest = new Map<string, number>()
function claim(species: string): () => boolean {
  const mine = (latest.get(species) ?? 0) + 1
  latest.set(species, mine)
  return () => latest.get(species) === mine
}

/**
 * 从照片抠出主体并存在本机。抠不好时存方形照片（kind 为 photo）。
 * 照片读不出来、或处理期间被后一次操作顶掉时返回 null。不抛异常。
 */
export async function makePetCutout(species: string, file: Blob): Promise<PetCutout | null> {
  const isLatest = claim(species)
  try {
    const { buildCutout } = await import('./make')
    const record = await buildCutout(file)
    if (!record || !isLatest()) return null
    return await save(species, record)
  } catch {
    return null
  }
}

export async function removePetCutout(species: string): Promise<void> {
  claim(species)
  await drop(species)
}
