// 账号名下的结果：换了设备打开自己的结果时，本机没有删除凭证，靠账号认出主人。
import { AUTH_PATHS, type ReadingListResponse, type SessionResponse } from "@/lib/auth/api-paths";
import { request } from "./client";

/** 登录了、而且这份结果在名下。没登录、账号功能没开、网络出错，都按「不是」处理。 */
export async function ownedByAccount(id: string, signal?: AbortSignal): Promise<boolean> {
  try {
    // 先问登录状态（未登录也是 200），免得访客的控制台里多一条 401
    const session = (await (await request(AUTH_PATHS.session, { signal })).json()) as SessionResponse;
    if (!session.user) return false;
    const list = (await (await request(AUTH_PATHS.readings, { signal })).json()) as ReadingListResponse;
    return list.items.some((r) => r.id === id);
  } catch {
    return false;
  }
}

/** 删除账号名下的结果，不需要删除凭证。 */
export async function deleteOwnedReading(species: string, id: string): Promise<void> {
  await request(AUTH_PATHS.deleteReading(species, id), { method: "DELETE" });
}
