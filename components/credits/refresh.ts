import { getSession } from "../account/client";
import { untilSettled } from "./settled";
import type { Credits } from "./store";

/** 再问一次余额：getSession 会记到 store 里，页头跟着变。问不到返回 null，不抛 */
export async function refreshCredits(signal?: AbortSignal): Promise<Credits> {
  try {
    return await untilSettled(async () => (await getSession(signal)).credits, signal);
  } catch {
    return null;
  }
}
