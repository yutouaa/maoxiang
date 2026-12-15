/**
 * 认领时发现已在别人名下的结果编号：只记下来、以后不再提示收进账号。
 * 本机那条记录（含删除凭证）不动——结果页靠它认出这份结果是在这台设备上起的盘（components/api/local 的 isMine）。
 */
const KEY = "maoxiang.claim-skip.v1";
const MAX_KEPT = 100;

export function skippedClaims(): Set<string> {
  try {
    const list = JSON.parse(window.localStorage.getItem(KEY) ?? "[]") as unknown;
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function skipClaims(ids: string[]): void {
  if (ids.length === 0) return;
  try {
    const next = [...new Set([...ids, ...skippedClaims()])].slice(0, MAX_KEPT);
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // localStorage 不可用：下次还会提示，再点一次结果一样
  }
}
