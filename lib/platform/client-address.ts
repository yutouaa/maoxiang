/**
 * 请求方地址：只用于限流计数（取到后马上加盐哈希，不落库、不进日志）。
 *
 * X-Forwarded-For 是逐跳追加的：每个代理把「它看到的对端地址」加在右边，最左一项是客户端自己写的，可以随便伪造。
 * 所以不取最左项，而是从右往左数 `TRUSTED_PROXY_HOPS` 项（默认 1：最近一层代理追加的那一项）。
 * - 前面有 N 层会追加该头的代理，就设成 N；
 * - 设成 0 表示不信任任何代理头，所有请求共用一个计数（本机直连、没有代理时用）；
 * - 链比跳数短（头被前面某一层丢了）时退回最左一项，总比没有强。
 * 没有代理、客户端直连时，这个头整个由客户端写，任何取法都能被伪造；那种情况下限流只能防误用，防不了对抗。
 */

export const DEFAULT_PROXY_HOPS = 1;
const MAX_PROXY_HOPS = 10;
/** 超长的项一律当作没有：真实地址（含 IPv6）不会超过这个长度。 */
const MAX_ENTRY_LENGTH = 64;

export function trustedProxyHops(env: Record<string, string | undefined> = process.env): number {
  const raw = env.TRUSTED_PROXY_HOPS?.trim();
  if (!raw) return DEFAULT_PROXY_HOPS;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > MAX_PROXY_HOPS) return DEFAULT_PROXY_HOPS;
  return n;
}

/** 取不到可信地址时返回 null，由调用方决定怎么归并。 */
export function clientAddress(headers: Headers, hops: number = trustedProxyHops()): string | null {
  if (hops <= 0) return null;
  const chain = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length <= MAX_ENTRY_LENGTH);
  if (chain.length > 0) return chain[Math.max(0, chain.length - hops)];
  const real = headers.get("x-real-ip")?.trim();
  return real && real.length <= MAX_ENTRY_LENGTH ? real : null;
}
