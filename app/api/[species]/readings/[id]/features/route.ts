import { errorBody, jsonResponse, readJsonBody } from "@/lib/platform/http";
import { handle } from "@/lib/platform/route";

/** PUT /api/{species}/readings/{id}/features：用户手改特征，全量替换，返回新的特征与古籍命中。 */
export async function PUT(req: Request, { params }: { params: Promise<{ species: string; id: string }> }) {
  return handle(req, async (rt) => {
    const { species, id } = await params;
    const body = await readJsonBody(req);
    if (body === undefined) return jsonResponse(errorBody("invalid_input", "请求内容不是合法的 JSON"), 400);
    return jsonResponse(await rt.orchestrator.editFeatures(species, id, body));
  });
}
