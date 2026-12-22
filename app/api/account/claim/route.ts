import { z } from "zod";
import { MAX_CLAIM_ITEMS, type ClaimResponse } from "@/lib/auth/api-paths";
import { AuthError } from "@/lib/auth/errors";
import { resultIdSchema, speciesIdSchema } from "@/lib/contracts";
import { assertSameOrigin, authJson, readAuthBody, requireUserId } from "@/lib/platform/auth-http";
import { handle } from "@/lib/platform/route";

const bodySchema = z.strictObject({
  items: z
    .array(z.strictObject({ species: speciesIdSchema, id: resultIdSchema, deleteToken: z.string().min(8).max(64) }))
    .min(1)
    .max(MAX_CLAIM_ITEMS),
});

/**
 * POST /api/account/claim  { items: [{ species, id, deleteToken }] }：把本机记着的匿名结果认领到我名下。
 * 凭「结果编号加删除凭证」证明这条结果是你的；每条各自给结果，重复认领不报错。要登录，只认同源请求。
 */
export async function POST(req: Request) {
  return handle(req, async (rt) => {
    assertSameOrigin(req, rt.siteUrl);
    const userId = await requireUserId(rt, req);
    const parsed = bodySchema.safeParse(await readAuthBody(req));
    if (!parsed.success) throw new AuthError("invalid_input");
    const body: ClaimResponse = { results: rt.orchestrator.claimReadings(userId, parsed.data.items) };
    return authJson(body);
  });
}
