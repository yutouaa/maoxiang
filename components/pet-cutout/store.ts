// 抠好的图存在这台设备的 IndexedDB 里（按物种各一张），下次直接用；用户可以删。不上传、不进日志。
// 存储不可用（无痕模式等）时只留在内存里。
// 没存过的访客不碰 IndexedDB（连库都不建）：localStorage 里记一个三态标志，见 STORED。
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
/**
 * 本机库里有没有存过图：没有这个键 → 不知道，先看库在不在（不会建库），在就打开读一次，读完记下；
 * '1' → 有（或可能有），打开库读；'0' → 库里一张都没有，不用打开。
 * 存之前先写 '1'（反过来，存完页面被关，下次会看不见）；删到一张不剩才写 '0'。
 */
const STORED = 'maoxiang.own-pet.stored'

function storedFlag(): string | null {
  try {
    return window.localStorage.getItem(STORED)
  } catch {
    return null // 读不了就当不知道，和没有标志时一样
  }
}

function setStoredFlag(value: '0' | '1') {
  try {
    window.localStorage.setItem(STORED, value)
  } catch {
    // 写不了就每次都读库，只是多一次
  }
}

/** 这台设备上建过库没有。不能这样问的浏览器（Firefox 126 以前）一律当“建过”，照旧打开读。 */
async function dbExists(): Promise<boolean> {
  try {
    if (typeof indexedDB.databases !== 'function') return true
    return (await indexedDB.databases()).some((d) => d.name === DB)
  } catch {
    return true
  }
}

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
  if (storedFlag() === '0') {
    current.set(species, null) // 本来就是 null，不必通知；标志管全部物种，'0' 说明哪个物种都没有
    return
  }
  loading.add(species)
  const before = storedFlag()
  try {
    // 从没建过库（也没标志）的新访客：不用建库也不用读，直接记下“没有”
    if (before === null && !(await dbExists())) {
      if (!current.has(species)) publish(species, null)
      if (storedFlag() === before) setStoredFlag('0')
      return
    }
    let stored = 0
    const record = await transact<CutoutRecord | undefined>('readonly', (s) => {
      // 同一个事务里顺带数一下库里一共有几张（不止这个物种），标志才不会因为别的物种而记错
      const count = s.count()
      count.onsuccess = () => (stored = count.result)
      return s.get(species)
    })
    // 读盘期间又存了或删了新的，以新的为准
    if (!current.has(species)) publish(species, record ?? null)
    // 标志在读盘期间被别处（别的标签页、本页刚存的）改过，就不去盖它
    if (stored > 0) setStoredFlag('1')
    else if (storedFlag() === before) setStoredFlag('0')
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
  setStoredFlag('1')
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
    const left = await transact<number>('readwrite', (s) => {
      s.delete(species)
      return s.count() // 同一个事务里，排在删除之后：还剩几张
    })
    if (left === 0) setStoredFlag('0')
  } catch {
    // 没有存储就没有可删的
  }
}
