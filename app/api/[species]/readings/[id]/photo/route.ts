import { DELETE_TOKEN_HEADER, MAX_PHOTO_BYTES, PHOTO_FIELD } from "@/lib/contracts";
import { userIdForAction } from "@/lib/platform/auth-http";
import { clientKey, errorBody, jsonResponse, readBodyCapped } from "@/lib/platform/http";
import { handle } from "@/lib/platform/route";

/** 表单边界与字段头等开销，留在照片上限之外。 */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

/** POST /api/{species}/readings/{id}/photo：multipart 字段 photo，≤ 2 MB；质检不过也是 200（status 为 rejected）。只有起盘的人能传。 */
export async function POST(req: Request, { params }: { params: Promise<{ species: string; id: string }> }) {
  return handle(req, async (rt) => {
    const { species, id } = await params;
    const ownerId = await userIdForAction(rt, req); // 默认要先登录；放在读请求体之前
    // 超大的请求不读进内存：声明的长度超限直接拒绝，分块传输（没有 Content-Length）读到上限就停
    const body = await readBodyCapped(req, MAX_PHOTO_BYTES + MULTIPART_OVERHEAD_BYTES);
    if (!body.ok) {
      return body.reason === "too_large"
        ? jsonResponse(errorBody("photo_too_large", "照片太大了，请压缩到 2 MB 以内再试"), 413)
        : jsonResponse(errorBody("invalid_input", "请求内容不是合法的表单"), 400);
    }
    let file: FormDataEntryValue | null = null;
    try {
      const form = await new Response(body.bytes as BodyInit, { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
      file = form.get(PHOTO_FIELD);
    } catch {
      return jsonResponse(errorBody("invalid_input", "请求内容不是合法的表单"), 400);
    }
    if (!(file instanceof File)) return jsonResponse(errorBody("invalid_input", "请求里没有照片"), 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const features = await rt.orchestrator.uploadPhoto(species, id, { bytes, mimeType: file.type }, { client: clientKey(req), signal: req.signal, ownerId, deleteToken: req.headers.get(DELETE_TOKEN_HEADER) });
    return jsonResponse(features);
  });
}
