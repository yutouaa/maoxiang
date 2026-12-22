// 抠好的图存在这台设备的 IndexedDB 里（按物种各一张），下次直接用；用户可以删。不上传、不进日志。
// 存储不可用（无痕模式等）时只留在内存里。
import type { CutoutRecord } from './make'

export interface PetCutout {
  /** blob: 地址 */
  url: string
  width: number
  height: number
  /** cutout：透明底、已裁到主体外框，按底边对齐摆放；photo：没抠成，是方形照片，放进圆窗用 */
  kind: 'cutout' | 'photo'
}

const DB = 'pet-cutout'
const STORE = 'cutouts'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function transact<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = run(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

const current = new Map<string, PetCutout | null>()
const listeners = new Map<string, Set<() => void>>()
const loading = new Set<string>()

function publish(species: string, record: CutoutRecord | null): PetCutout | null {
  const old = current.get(species)
  const next = record ? { url: URL.createObjectURL(record.blob), width: record.width, height: record.height, kind: record.kind } : null
  current.set(species, next)
  for (const f of listeners.get(species) ?? []) f()
  if (old) setTimeout(() => URL.revokeObjectURL(old.url), 1000) // 等页面换掉旧地址再收
  return next
}

async function load(species: string) {
  if (current.has(species) || loading.has(species)) return
  loading.add(species)
  try {
    const record = await transact<CutoutRecord | undefined>('readonly', (s) => s.get(species))
    // 读盘期间又存了或删了新的，以新的为准
    if (!current.has(species)) publish(species, record ?? null)
  } catch {
    if (!current.has(species)) publish(species, null)
  } finally {
    loading.delete(species)
  }
}

export function subscribe(species: string, onChange: () => void): () => void {
  let set = listeners.get(species)
  if (!set) listeners.set(species, (set = new Set()))
  set.add(onChange)
  void load(species)
  return () => set.delete(onChange)
}

export function snapshot(species: string): PetCutout | null {
  return current.get(species) ?? null
}

export async function save(species: string, record: CutoutRecord): Promise<PetCutout> {
  const published = publish(species, record)!
  try {
    await transact('readwrite', (s) => s.put(record, species))
  } catch {
    // 存不下就只在本页有效
  }
  return published
}

export async function drop(species: string): Promise<void> {
  publish(species, null)
  try {
    await transact('readwrite', (s) => s.delete(species))
  } catch {
    // 没有存储就没有可删的
  }
}
