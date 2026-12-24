import { AuthError } from "@/lib/auth/errors";
import { DELETE_TOKEN_HEADER } from "@/lib/contracts";
import { optionalUserId } from "@/lib/platform/auth-http";
import { clientKey, errorBody, jsonResponse, readJsonBody } from "@/lib/platform/http";
import { handle } from "@/lib/platform/route";

/**
 * PUT /api/{species}/readings/{id}/features：用户手改特征，全量替换，返回新的特征与古籍命中。
 * 只有起盘的人能改：结果在登录的账号名下，或带着删除凭证（有凭证就不用登录）。
 */
export async function PUT(req: Request, { params }: { params: Promise<{ species: string; id: string }> }) {
  return handle(req, async (rt) => {
    const { species, id } = await params;
    const ownerId = await optionalUserId(rt, req);
    const deleteToken = req.headers.get(DELETE_TOKEN_HEADER);
    // 两样都没有：多半是换了设备、登录又过期了，说「请先登录」比「不是你的」有用
    if (rt.loginRequired && !ownerId && !deleteToken) throw new AuthError("unauthorized");
    const body = await readJsonBody(req);
    if (body === undefined) return jsonResponse(errorBody("invalid_input", "请求内容不是合法的 JSON"), 400);
    return jsonResponse(await rt.orchestrator.editFeatures(species, id, body, { client: clientKey(req), ownerId, deleteToken }));
  });
}
