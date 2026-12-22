import { clientKey } from "@/lib/platform/http";
import { assertSameOrigin, authJson, readAuthBody, requireString } from "@/lib/platform/auth-http";
import { handle } from "@/lib/platform/route";

/** POST /api/auth/verify  { phone, code }：校验验证码并登录；没有账号就顺带注册。会话放在 HttpOnly cookie 里，响应体不含会话令牌。 */
export async function POST(req: Request) {
  return handle(req, async (rt) => {
    assertSameOrigin(req, rt.siteUrl);
    const body = await readAuthBody(req);
    const phone = requireString(body, "phone", 32);
    const code = requireString(body, "code", 16);
    const { value, setCookie } = await rt.auth.verifyCode(phone, code, { client: clientKey(req), headers: req.headers });
    return authJson({ user: value }, { setCookie, req });
  });
}
