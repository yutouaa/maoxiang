import { assertSameOrigin, authJson } from "@/lib/platform/auth-http";
import { handle } from "@/lib/platform/route";

/** POST /api/auth/sign-out：退出登录（服务端作废会话并清 cookie）。只认同源请求。 */
export async function POST(req: Request) {
  return handle(req, async (rt) => {
    assertSameOrigin(req, rt.siteUrl);
    const setCookie = await rt.auth.signOut(req.headers);
    return authJson({ ok: true }, { setCookie, req });
  });
}
