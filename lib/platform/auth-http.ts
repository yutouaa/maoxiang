import { AuthError } from "@/lib/auth/errors";
import { readBodyCapped } from "./http";

/** 账号接口的 HTTP 辅助：带 Set-Cookie 的 JSON 响应、请求体读取、来源检查。 */

/** 账号接口的 JSON 请求体上限：真实请求只有几十字节。 */
export const MAX_AUTH_BODY_BYTES = 2 * 1024;

/** 响应带零到多条 Set-Cookie（Headers 里同名头要用 append，不能塞进普通对象）。 */
export function authJson(body: unknown, opts: { status?: number; setCookie?: string[]; headers?: Record<string, string> } = {}): Response {
  const headers = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...opts.headers });
  for (const c of opts.setCookie ?? []) headers.append("set-cookie", c);
  return new Response(JSON.stringify(body), { status: opts.status ?? 200, headers });
}

/**
 * 读 JSON 对象请求体：必须是 application/json、不超过上限、是个对象。任何一条不满足都报 invalid_input。
 * 要求 JSON 内容类型是顺手的一道防线：跨站的 <form> 提交发不出这个类型（要发就得先过 CORS 预检，而我们不开 CORS）。
 */
export async function readAuthBody(req: Request): Promise<Record<string, unknown>> {
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) throw new AuthError("invalid_input");
  const body = await readBodyCapped(req, MAX_AUTH_BODY_BYTES);
  if (!body.ok) throw new AuthError("invalid_input");
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(body.bytes));
  } catch {
    throw new AuthError("invalid_input");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new AuthError("invalid_input");
  return parsed as Record<string, unknown>;
}

export function requireString(body: Record<string, unknown>, key: string, maxLength: number): string {
  const v = body[key];
  if (typeof v !== "string" || v.length === 0 || v.length > maxLength) throw new AuthError("invalid_input");
  return v;
}

/**
 * 带 cookie 的写操作只认同源：浏览器对跨站的 POST 一定会带上 Origin，对不上就拒绝。
 * 没有 Origin 的（curl、服务端调用）再看 Sec-Fetch-Site：写着 cross-site 也拒绝；两个头都没有说明不是浏览器发的，
 * 而 CSRF 只发生在浏览器里（要靠浏览器自动带上 cookie），放行。
 * 同源的判断：与站点地址（SITE_URL）一致，或与本次请求自己的 Origin（取请求地址）一致。
 */
export function assertSameOrigin(req: Request, siteUrl: string | null): void {
  const origin = req.headers.get("origin");
  if (origin !== null) {
    const allowed = new Set<string>();
    if (siteUrl) allowed.add(siteUrl);
    try {
      allowed.add(new URL(req.url).origin);
    } catch {
      // 请求地址解析不了就只认 SITE_URL
    }
    if (!allowed.has(origin)) throw new AuthError("forbidden");
    return;
  }
  if (req.headers.get("sec-fetch-site") === "cross-site") throw new AuthError("forbidden");
}
