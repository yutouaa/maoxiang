import type { SessionResponse } from "@/lib/auth/api-paths";
import { authJson } from "@/lib/platform/auth-http";
import { handle } from "@/lib/platform/route";

/** GET /api/auth/session：当前登录状态。未登录、账号功能关闭都是 200（user 为 null），页面据此决定显示什么。 */
export async function GET(req: Request) {
  return handle(req, async (rt) => {
    const session = await rt.auth.getSession(req.headers);
    const body: SessionResponse = { enabled: rt.auth.enabled, methods: [...rt.auth.methods], user: session?.value ?? null };
    // 会话快到期时带回续期的 Set-Cookie
    return authJson(body, { setCookie: session?.setCookie, req });
  });
}
