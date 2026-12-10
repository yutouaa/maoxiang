import { MAX_PHOTO_BYTES, PHOTO_FIELD } from "@/lib/contracts";
import { clientKey, errorBody, jsonResponse } from "@/lib/platform/http";
import { handle } from "@/lib/platform/route";

/** POST /api/{species}/readings/{id}/photo：multipart 字段 photo，≤ 2 MB；质检不过也是 200（status 为 rejected）。 */
export async function POST(req: Request, { params }: { params: Promise<{ species: string; id: string }> }) {
  return handle(async (rt) => {
    const { species, id } = await params;
    // 先看声明的长度，超大的请求不读进内存（留出表单边界等开销）
    const declared = Number(req.headers.get("content-length") ?? "0");
    if (declared > MAX_PHOTO_BYTES + 64 * 1024) {
      return jsonResponse(errorBody("photo_too_large", "照片太大了，请压缩到 2 MB 以内再试"), 413);
    }
    let file: FormDataEntryValue | null = null;
    try {
      file = (await req.formData()).get(PHOTO_FIELD);
    } catch {
      return jsonResponse(errorBody("invalid_input", "请求内容不是合法的表单"), 400);
    }
    if (!(file instanceof File)) return jsonResponse(errorBody("invalid_input", "请求里没有照片"), 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const features = await rt.orchestrator.uploadPhoto(species, id, { bytes, mimeType: file.type }, { client: clientKey(req), signal: req.signal });
    return jsonResponse(features);
  });
}
