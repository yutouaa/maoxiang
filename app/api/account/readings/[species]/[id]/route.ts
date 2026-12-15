import { assertSameOrigin, requireUserId } from "@/lib/platform/auth-http";
import { handle } from "@/lib/platform/route";

type Ctx = { params: Promise<{ species: string; id: string }> };

/** DELETE /api/account/readings/{species}/{id}：删除我名下的一条结果，成功 204。不需要删除凭证，但只能删自己的。 */
export async function DELETE(req: Request, { params }: Ctx) {
  return handle(req, async (rt) => {
    assertSameOrigin(req, rt.siteUrl);
    const userId = await requireUserId(rt, req);
    const { species, id } = await params;
    rt.orchestrator.deleteOwned(userId, species, id);
    return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  });
}
