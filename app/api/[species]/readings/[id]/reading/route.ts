import { clientKey, ndjsonResponse } from "@/lib/platform/http";
import { handle } from "@/lib/platform/route";

/**
 * POST /api/{species}/readings/{id}/reading：生成解读，NDJSON 事件流（文法见 docs/contracts.md）。
 * 已完成的记录再次请求会重放，不再调模型；正在生成时返回 409。
 */
export async function POST(req: Request, { params }: { params: Promise<{ species: string; id: string }> }) {
  return handle(async (rt) => {
    const { species, id } = await params;
    const abort = new AbortController();
    req.signal.addEventListener("abort", () => abort.abort(), { once: true });
    const opened = await rt.orchestrator.openReading(species, id, { client: clientKey(req), signal: abort.signal });
    return ndjsonResponse(opened, abort);
  });
}
