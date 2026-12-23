/**
 * 余额里有一笔「扣了还没结」时（刚离开写到一半的页面，服务端马上要退），隔一会儿再问，免得把退回之前的余额当真。
 * 最多等五秒：别的页面正写着解读时也会一直有这么一笔，那就按眼下的余额说。
 */
const WAITS_MS = [500, 1500, 3000];

export async function untilSettled<T extends { pending: boolean } | null>(ask: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  let got = await ask();
  for (const ms of WAITS_MS) {
    if (!got?.pending || signal?.aborted) break;
    await new Promise((resolve) => setTimeout(resolve, ms));
    if (signal?.aborted) break;
    got = await ask();
  }
  return got;
}
