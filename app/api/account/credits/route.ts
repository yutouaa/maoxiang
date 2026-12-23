import { AuthError } from "@/lib/auth/errors";
import { MAX_CREDIT_ENTRIES, type CreditsResponse } from "@/lib/credits/rules";
import { requireUserId } from "@/lib/platform/auth-http";
import { jsonResponse } from "@/lib/platform/http";
import { handle } from "@/lib/platform/route";

/** GET /api/account/credits：我的点数余额与最近的明细（新的在前）。要登录；没开点数时 404。 */
export async function GET(req: Request) {
  return handle(req, async (rt) => {
    const userId = await requireUserId(rt, req);
    if (!rt.credits) throw new AuthError("auth_disabled", "没有开启点数");
    const body: CreditsResponse = {
      balance: rt.credits.balance(userId),
      pending: rt.credits.pending(userId),
      entries: rt.credits.entries(userId, MAX_CREDIT_ENTRIES),
    };
    return jsonResponse(body);
  });
}
