import { useSyncExternalStore } from "react";
import type { SessionResponse } from "@/lib/auth/api-paths";
import { READING_COST } from "@/lib/credits/rules";

/**
 * 点数余额，整站共用一份：页头右上角显示它。
 * 余额随登录状态一起回来，谁问的（页头、账号页、合盘页）都记到这里，页头不用再问一遍；换页时也还在，页头不会闪。
 * 问不到（断网、出错）就保持原样：这里只管显示，扣不扣、够不够以服务端为准。
 */
export type Credits = SessionResponse["credits"];

let current: Credits = null;
/** 已经发出的最大编号、已经采纳的最大编号、还没回来的个数 */
let asked = 0;
let adopted = 0;
let inFlight = 0;
const listeners = new Set<() => void>();

function set(next: Credits) {
  current = next;
  for (const f of listeners) f();
}

/** 去问之前调一次，回来时把余额交给它返回的函数（没问到就交 undefined）。先问的后到，作废：不会盖掉更新的余额 */
export function askingCredits(): (next: Credits | undefined) => void {
  const mine = ++asked;
  inFlight++;
  return (next) => {
    inFlight--;
    if (next === undefined || mine < adopted) return;
    adopted = mine;
    set(next);
  };
}

/** 退出登录、注销之后：余额马上收起来，还在路上的旧余额也不要了 */
export function forgetBalance(): void {
  askingCredits()(current && { balance: null, pending: false });
}

/** 这次打开网站以来还没人问到过，也没人正在问 */
export const creditsUnknown = () => adopted === 0 && inFlight === 0;

export const readCredits = (): Credits => current;

function subscribe(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

export function useCredits(): Credits {
  return useSyncExternalStore(subscribe, readCredits, () => null);
}

/** 登录了、开着点数、但看着不够一次解读 */
export function isShort(credits: Credits): credits is { balance: number; pending: boolean } {
  return !!credits && credits.balance !== null && credits.balance < READING_COST;
}
