import { DELETE_TOKEN_HEADER } from "@/lib/contracts";
import { userIdForAction } from "@/lib/platform/auth-http";
import { clientKey, ndjsonResponse } from "@/lib/platform/http";
import { handle } from "@/lib/platform/route";

/**
 * POST /api/{species}/readings/{id}/reading：生成解读，NDJSON 事件流（文法见 docs/contracts.md）。
 * 已完成的记录再次请求会重放，不再调模型；正在生成时返回 409。默认要先登录（分享出去的结果页走 GET 读记录，不经过这里），
 * 而且只有起盘的人能生成（名下的账号，或带着删除凭证）；从登录的账号扣点数，没拿到完整的 AI 解读就退回（见 docs/credits.md）；点数不够是 402。
 */
export async function POST(req: Request, { params }: { params: Promise<{ species: string; id: string }> }) {
  return handle(req, async (rt) => {
    const { species, id } = await params;
    const ownerId = await userIdForAction(rt, req);
    // 客户端断开（或已经断开）就中止：上游模型调用随之取消，不再为没人看的解读花钱
    const abort = new AbortController();
    if (req.signal.aborted) abort.abort();
    else req.signal.addEventListener("abort", () => abort.abort(), { once: true });
    const opened = await rt.orchestrator.openReading(species, id, { client: clientKey(req), signal: abort.signal, ownerId, deleteToken: req.headers.get(DELETE_TOKEN_HEADER) });
    return ndjsonResponse(opened, abort);
  });
}
