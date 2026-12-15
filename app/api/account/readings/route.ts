import type { ReadingListResponse } from "@/lib/auth/api-paths";
import { requireUserId } from "@/lib/platform/auth-http";
import { jsonResponse } from "@/lib/platform/http";
import { handle } from "@/lib/platform/route";

/** GET /api/account/readings：我名下的结果列表（新的在前，不含盘面与解读）。要登录。 */
export async function GET(req: Request) {
  return handle(req, async (rt) => {
    const userId = await requireUserId(rt, req);
    const body: ReadingListResponse = { items: rt.orchestrator.listOwned(userId) };
    return jsonResponse(body);
  });
}
