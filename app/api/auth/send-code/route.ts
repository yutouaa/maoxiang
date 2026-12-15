import { clientKey } from "@/lib/platform/http";
import { assertSameOrigin, authJson, readAuthBody, requireString } from "@/lib/platform/auth-http";
import { handle } from "@/lib/platform/route";

/** POST /api/auth/send-code  { phone }：给手机号发验证码。不透露这个号码有没有注册过。 */
export async function POST(req: Request) {
  return handle(req, async (rt) => {
    assertSameOrigin(req, rt.siteUrl);
    const body = await readAuthBody(req);
    const phone = requireString(body, "phone", 32);
    const sent = await rt.auth.sendCode(phone, { client: clientKey(req) });
    return authJson(sent);
  });
}
