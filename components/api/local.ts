/**
 * 本机记住结果：只存「结果编号 + 删除凭证 + 猫名 + 创建时间」，用于之后删除或回看。
 * 不存生日、不存照片。localStorage 不可用（隐私模式）时静默跳过，不影响主流程。
 */
export interface RememberedReading {
  id: string;
  species: string;
  name: string;
  deleteToken: string;
  createdAt: string;
}

const KEY = "maoxiang.readings.v1";
const MAX_KEPT = 20;
// 本次打开里起的盘（编号 → 删除凭证）：localStorage 写不进时（隐私模式、配额满），刚起盘的人也不能被当成访客，还要能接着改、能删
const createdHere = new Map<string, string>();

function readAll(): RememberedReading[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? (list as RememberedReading[]).filter((r) => r && typeof r.id === "string") : [];
  } catch {
    return [];
  }
}

function writeAll(list: RememberedReading[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_KEPT)));
  } catch {
    // 配额满或被禁用：忽略
  }
}

export function rememberReading(r: Omit<RememberedReading, "createdAt">): void {
  createdHere.set(r.id, r.deleteToken);
  const list = readAll().filter((x) => x.id !== r.id);
  writeAll([{ ...r, createdAt: new Date().toISOString() }, ...list]);
}

export function listRemembered(species?: string): RememberedReading[] {
  return readAll().filter((r) => !species || r.species === species);
}

export function getDeleteToken(id: string): string | null {
  return readAll().find((r) => r.id === id)?.deleteToken ?? createdHere.get(id) ?? null;
}

/** 这份结果是不是本机起的盘：结果页据此区分主人与点开分享链接的访客。只是界面上的区分，能不能改、能不能删以服务端验凭证为准 */
export function isMine(id: string): boolean {
  return getDeleteToken(id) !== null;
}

export function forgetReading(id: string): void {
  createdHere.delete(id);
  writeAll(readAll().filter((r) => r.id !== id));
}
