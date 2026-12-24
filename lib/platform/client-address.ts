import { isIP } from "node:net";

/**
 * 请求方地址：只用于限流计数（取到后马上加盐哈希，不落库、不进日志）。
 *
 * X-Forwarded-For 是逐跳追加的：每个代理把「它看到的对端地址」加在右边，最左一项是客户端自己写的，可以随便伪造。
 * 所以不取最左项，而是从右往左数 `TRUSTED_PROXY_HOPS` 项（默认 1：最近一层代理追加的那一项）。
 * - 前面有 N 层会追加该头的代理，就设成 N；
 * - 设成 0 表示不信任任何代理头，所有请求共用一个计数（本机直连、没有代理时用）；
 * - 链比跳数短（头被前面某一层丢了）时退回最左一项，总比没有强。
 * 没有代理、客户端直连时，这个头整个由客户端写，任何取法都能被伪造；那种情况下限流只能防误用，防不了对抗。
 *
 * 取到的地址再归并成「来源」（见 sourceOf）：一户、一台手机拿到的 IPv6 是一整个 /64，尾号随便换，按完整地址计数等于没有上限。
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

/** IPv6 的 8 组 16 位数；a 必须是合法的 IPv6（isIP 认过）。 */
function hextets(a: string): number[] {
  // 交给 URL 归成全十六进制的写法（内嵌的点分 IPv4 也会换算），再把 :: 省掉的零补齐
  const [head, tail] = new URL(`http://[${a}]`).hostname.slice(1, -1).split("::");
  const groups = (part: string | undefined) => (part ? part.split(":").map((g) => parseInt(g, 16)) : []);
  const left = groups(head);
  const right = groups(tail);
  return [...left, ...Array<number>(8 - left.length - right.length).fill(0), ...right];
}

/**
 * 把一个地址归成限流用的来源：
 * - IPv6 只取前 64 位；
 * - 写成 IPv6 的 IPv4（::ffff:1.2.3.4）还原成 IPv4，和直接写的算同一个来源；
 * - 去掉方括号、端口、网卡名：有的代理会把端口一起写进来，每条连接都不同。
 * 认不出是地址的原样返回。
 */
export function sourceOf(entry: string): string {
  const bare = entry
    .replace(/^\[([^\]]+)\](?::\d+)?$/, "$1")
    .replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, "$1")
    .replace(/%.*$/, "");
  const version = isIP(bare);
  if (version !== 6) return version === 4 ? bare : entry;
  const g = hextets(bare);
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join(".");
  return `${g.slice(0, 4).map((x) => x.toString(16)).join(":")}::/64`;
}

/** 请求来自哪个来源（归并后的地址，见 sourceOf）。取不到可信地址时返回 null，由调用方决定怎么归并。 */
export function clientAddress(headers: Headers, hops: number = trustedProxyHops()): string | null {
  if (hops <= 0) return null;
  const chain = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length <= MAX_ENTRY_LENGTH);
  if (chain.length > 0) return sourceOf(chain[Math.max(0, chain.length - hops)]);
  const real = headers.get("x-real-ip")?.trim();
  return real && real.length <= MAX_ENTRY_LENGTH ? sourceOf(real) : null;
}
