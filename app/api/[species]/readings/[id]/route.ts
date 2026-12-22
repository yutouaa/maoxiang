import { DELETE_TOKEN_HEADER } from "@/lib/contracts";
import { jsonResponse } from "@/lib/platform/http";
import { handle } from "@/lib/platform/route";

type Ctx = { params: Promise<{ species: string; id: string }> };

/** GET /api/{species}/readings/{id}：取记录（刷新恢复、结果页、分享页）。不含生日。 */
export async function GET(req: Request, { params }: Ctx) {
  return handle(req, async (rt) => {
    const { species, id } = await params;
    return jsonResponse(await rt.orchestrator.currentRecord(species, id));
  });
}

/** DELETE /api/{species}/readings/{id}：凭 X-Delete-Token 删除，成功 204。 */
export async function DELETE(req: Request, { params }: Ctx) {
  return handle(req, async (rt) => {
    const { species, id } = await params;
    rt.orchestrator.deleteReading(species, id, req.headers.get(DELETE_TOKEN_HEADER));
    return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  });
}
