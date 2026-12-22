import { userIdForAction } from "@/lib/platform/auth-http";
import { clientKey, errorBody, jsonResponse, readJsonBody } from "@/lib/platform/http";
import { handle } from "@/lib/platform/route";

/** POST /api/{species}/readings：建草稿并排盘，立刻返回盘面与删除凭证。默认要先登录，结果归到账号名下。 */
export async function POST(req: Request, { params }: { params: Promise<{ species: string }> }) {
  return handle(req, async (rt) => {
    const { species } = await params;
    const ownerId = await userIdForAction(rt, req);
    const body = await readJsonBody(req);
    if (body === undefined) return jsonResponse(errorBody("invalid_input", "请求内容不是合法的 JSON"), 400);
    const created = await rt.orchestrator.createReading(species, body, { client: clientKey(req), signal: req.signal, ownerId });
    return jsonResponse(created);
  });
}
