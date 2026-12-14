/**
 * 前端到编排接口的调用（契约见 docs/contracts.md 第 2 节）。页面只通过这里发请求，请求只发往本域名。
 * 路径与常量取自 lib/contracts/api-paths，类型只用 import type：这个文件不依赖 zod，输入页引它不会把校验器带进浏览器。
 * 响应体在边界处不再二次校验（服务端已按契约产出）；事件流要逐行校验，放在 ./stream（只有结果页用）。
 */
import { API_PATHS, DELETE_TOKEN_HEADER, PHOTO_FIELD } from "@/lib/contracts/api-paths";
import type {
  CreateReadingResponse,
  FeaturesEditResponse,
  FeaturesJSON,
  PetInput,
  ReadingRecord,
} from "@/lib/contracts";
import { asApiError, readApiError } from "./errors";

/** 供 ./stream 复用；页面代码不直接用，请用下面具名的函数。 */
export async function request(input: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(input, init);
  } catch (err) {
    throw asApiError(err);
  }
  if (!res.ok) throw await readApiError(res);
  return res;
}

const json = (body: unknown): RequestInit => ({
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** 1 创建草稿并排盘 */
export async function createReading(input: PetInput, signal?: AbortSignal): Promise<CreateReadingResponse> {
  const res = await request(API_PATHS.create(input.species), { method: "POST", ...json(input), signal });
  return (await res.json()) as CreateReadingResponse;
}

/** 5 取记录（刷新恢复、结果页） */
export async function getRecord(species: string, id: string, signal?: AbortSignal): Promise<ReadingRecord> {
  const res = await request(API_PATHS.record(species, id), { signal, cache: "no-store" });
  return (await res.json()) as ReadingRecord;
}

/** 2 上传已在本机压缩、去 EXIF 的照片，得到识别结果。质检不过也是 200（status 为 rejected） */
export async function uploadPhoto(species: string, id: string, photo: Blob, signal?: AbortSignal): Promise<FeaturesJSON> {
  const form = new FormData();
  form.append(PHOTO_FIELD, photo, "photo.jpg");
  const res = await request(API_PATHS.photo(species, id), { method: "POST", body: form, signal });
  return (await res.json()) as FeaturesJSON;
}

/** 3 手改特征（全量替换：提交的就是最终清单） */
export async function putFeatures(
  species: string,
  id: string,
  features: Array<{ feature: string; value: string }>,
  signal?: AbortSignal,
): Promise<FeaturesEditResponse> {
  const res = await request(API_PATHS.features(species, id), { method: "PUT", ...json({ features }), signal });
  return (await res.json()) as FeaturesEditResponse;
}

/** 6 删除（凭创建时返回的删除凭证） */
export async function deleteReading(species: string, id: string, token: string): Promise<void> {
  await request(API_PATHS.record(species, id), { method: "DELETE", headers: { [DELETE_TOKEN_HEADER]: token } });
}
