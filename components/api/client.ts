/**
 * 前端到编排接口的调用（契约见 docs/contracts.md 第 2 节）。页面只通过这里发请求，请求只发往本域名。
 * 类型与路径都来自 lib/contracts；响应体在边界处不再二次校验（服务端已按契约产出），
 * 只有事件流因为是增量解析，由契约的 readEventStream 负责校验每一行。
 */
import {
  API_PATHS,
  DELETE_TOKEN_HEADER,
  PHOTO_FIELD,
  readEventStream,
  type CreateReadingResponse,
  type FeaturesEditResponse,
  type FeaturesJSON,
  type PetInput,
  type ReadingRecord,
  type StreamEvent,
} from "@/lib/contracts";
import { ApiError, asApiError, readApiError } from "./errors";

async function request(input: string, init?: RequestInit): Promise<Response> {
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

/**
 * 4 生成解读：异步迭代事件。HTTP 层面的错误（404、409、429）在迭代开始前抛 ApiError；
 * 流中的 error 事件原样作为事件交给调用方。流在 done 或 error 之前断开，抛 ApiError("stream_interrupted")。
 */
export async function* streamReading(species: string, id: string, signal?: AbortSignal): AsyncGenerator<StreamEvent> {
  const res = await request(API_PATHS.reading(species, id), { method: "POST", signal });
  if (!res.body) throw new ApiError("stream_interrupted", "解读中断了，请重试。", 0);
  let ended = false;
  try {
    for await (const event of readEventStream(res.body)) {
      if (event.type === "done" || event.type === "error") ended = true;
      yield event;
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError("stream_interrupted", "解读中断了，请重试。", 0);
  }
  if (!ended && !signal?.aborted) throw new ApiError("stream_interrupted", "解读中断了，请重试。", 0);
}

/** 6 删除（凭创建时返回的删除凭证） */
export async function deleteReading(species: string, id: string, token: string): Promise<void> {
  await request(API_PATHS.record(species, id), { method: "DELETE", headers: { [DELETE_TOKEN_HEADER]: token } });
}
