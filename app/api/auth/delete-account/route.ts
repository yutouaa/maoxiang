import { AuthError } from "@/lib/auth/errors";
import { assertSameOrigin, authJson, readAuthBody } from "@/lib/platform/auth-http";
import { handle } from "@/lib/platform/route";

/**
 * POST /api/auth/delete-account  { confirm: true }：注销账号，账号、会话与名下所有结果一并删除，不可恢复。
 * 要登录，只认同源请求；请求体里必须明确写 confirm: true，防止误调用。
 */
export async function POST(req: Request) {
  return handle(req, async (rt) => {
    assertSameOrigin(req, rt.siteUrl);
    const body = await readAuthBody(req);
    if (body.confirm !== true) throw new AuthError("invalid_input");
    const setCookie = await rt.auth.deleteAccount(req.headers);
    return authJson({ ok: true }, { setCookie, req });
  });
}
