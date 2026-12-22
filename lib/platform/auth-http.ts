import { AuthError } from "@/lib/auth/errors";
import { readBodyCapped } from "./http";
import type { Runtime } from "./runtime";

/** 账号接口的 HTTP 辅助：带 Set-Cookie 的 JSON 响应、请求体读取、来源检查。 */

/** 账号接口的 JSON 请求体上限：真实请求只有几十字节。 */
export const MAX_AUTH_BODY_BYTES = 2 * 1024;

/**
 * 响应带零到多条 Set-Cookie（Headers 里同名头要用 append，不能塞进普通对象）。
 * 传了 req 且它是经 https 进来的，cookie 一律带上 Secure，不靠 SITE_URL 配没配对。
 * 依据是 X-Forwarded-Proto：终结 TLS 的代理会写它，直连时 Next 按连接补 http，所以本机与局域网的 http 访问不受影响。
 */
export function authJson(
  body: unknown,
  opts: { status?: number; setCookie?: string[]; headers?: Record<string, string>; req?: Request } = {},
): Response {
  const headers = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...opts.headers });
  const https = opts.req?.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase() === "https";
  for (const c of opts.setCookie ?? []) headers.append("set-cookie", https && !/;\s*secure(;|$)/i.test(c) ? `${c}; Secure` : c);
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
 * 同源的判断：Origin 的主机（含端口）与站点地址（SITE_URL）一致，或与请求头里的 Host、X-Forwarded-Host 一致。
 * 不拿请求地址（req.url）比：Next 在服务端拼出来的主机名不一定是浏览器访问的那个（`next start -H 127.0.0.1` 时是 localhost），
 * 拿它比会把正常的同源请求拒掉。浏览器自己写 Origin 与 Host，别的网站改不了；X-Forwarded-Host 是自定义头，
 * 跨站的页面带它会先触发预检，而这里不回应跨域预检，所以伪造不了。
 */
export function assertSameOrigin(req: Request, siteUrl: string | null): void {
  const origin = req.headers.get("origin");
  if (origin !== null) {
    const hostOf = (value: string): string | null => {
      try {
        return new URL(value).host.toLowerCase();
      } catch {
        return null; // Origin: null（沙箱 iframe 等）或写坏了
      }
    };
    const from = hostOf(origin);
    const allowed = new Set<string>();
    if (siteUrl) {
      const site = hostOf(siteUrl);
      if (site) allowed.add(site);
    }
    const host = req.headers.get("host")?.trim().toLowerCase();
    if (host) allowed.add(host);
    const forwarded = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase();
    if (forwarded) allowed.add(forwarded);
    if (from === null || !allowed.has(from)) throw new AuthError("forbidden");
    return;
  }
  if (req.headers.get("sec-fetch-site") === "cross-site") throw new AuthError("forbidden");
}

/** 必须已登录：账号功能关闭报 auth_disabled，没登录报 unauthorized。返回账号 id。 */
export async function requireUserId(rt: Runtime, req: Request): Promise<string> {
  if (!rt.auth.enabled) throw new AuthError("auth_disabled");
  const session = await rt.auth.getSession(req.headers);
  if (!session) throw new AuthError("unauthorized");
  return session.value.id;
}

/**
 * 可选登录：登录了返回账号 id，否则 null（匿名照常用）。跨站来的请求一律当匿名，
 * 免得别的网站借你的 cookie 往你的账号里塞东西。
 */
export async function optionalUserId(rt: Runtime, req: Request): Promise<string | null> {
  if (!rt.auth.enabled) return null;
  try {
    assertSameOrigin(req, rt.siteUrl);
  } catch {
    return null;
  }
  return (await rt.auth.getSession(req.headers))?.value.id ?? null;
}

/**
 * 起盘、照片识别、生成解读这些建记录、花钱的动作用：要求登录时没登录报 unauthorized，跨站请求直接拒绝；
 * 不要求登录时同 optionalUserId。返回账号 id 或 null。
 */
export async function userIdForAction(rt: Runtime, req: Request): Promise<string | null> {
  if (!rt.loginRequired) return optionalUserId(rt, req);
  assertSameOrigin(req, rt.siteUrl);
  return requireUserId(rt, req);
}
