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
import { ApiError, TIMEOUT_ERROR_MESSAGE, asApiError, readApiError } from "./errors";
import { getDeleteToken } from "./local";

/**
 * 「很快就该回来」的请求（起盘、取记录、改特征、删除）等响应头的时间：超过就报超时，
 * 不让弱网下卡住的连接把按钮一直锁在「处理中」。照片识别与解读流可能要很久，调用时传 null 不设限。
 */
const RESPONSE_HEADER_TIMEOUT_MS = 30_000;

/** 把调用方的取消与超时合成一个信号。只在响应头到达前计时（stop 只停计时器），之后调用方取消仍然通到响应体。 */
function withTimeout(caller: AbortSignal | null | undefined, ms: number) {
  const ctl = new AbortController();
  let timedOut = false;
  if (caller?.aborted) ctl.abort();
  else caller?.addEventListener("abort", () => ctl.abort(), { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    ctl.abort();
  }, ms);
  return { signal: ctl.signal, timedOut: () => timedOut, stop: () => clearTimeout(timer) };
}

/** 供 ./stream 复用；页面代码不直接用，请用下面具名的函数。 */
export async function request(input: string, init?: RequestInit, timeoutMs: number | null = RESPONSE_HEADER_TIMEOUT_MS): Promise<Response> {
  const guard = timeoutMs === null ? null : withTimeout(init?.signal, timeoutMs);
  let res: Response;
  try {
    res = await fetch(input, guard ? { ...init, signal: guard.signal } : init);
  } catch (err) {
    if (guard?.timedOut()) throw new ApiError("timeout", TIMEOUT_ERROR_MESSAGE, 0);
    throw asApiError(err);
  } finally {
    guard?.stop();
  }
  if (!res.ok) throw await readApiError(res);
  return res;
}

const json = (body: unknown): { headers: Record<string, string>; body: string } => ({
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** 改草稿（传照片、改特征、生成解读）只认起盘的人：本机记着删除凭证就带上；没有就靠登录的账号。 */
export function ownerHeaders(id: string): Record<string, string> {
  const token = getDeleteToken(id);
  return token ? { [DELETE_TOKEN_HEADER]: token } : {};
}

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
  // 识别要等模型，服务端自有超时与重试，这里不另设上限
  const res = await request(API_PATHS.photo(species, id), { method: "POST", headers: ownerHeaders(id), body: form, signal }, null);
  return (await res.json()) as FeaturesJSON;
}

/** 3 手改特征（全量替换：提交的就是最终清单） */
export async function putFeatures(
  species: string,
  id: string,
  features: Array<{ feature: string; value: string }>,
  signal?: AbortSignal,
): Promise<FeaturesEditResponse> {
  const { headers, body } = json({ features });
  const res = await request(API_PATHS.features(species, id), { method: "PUT", headers: { ...headers, ...ownerHeaders(id) }, body, signal });
  return (await res.json()) as FeaturesEditResponse;
}

/** 6 删除（凭创建时返回的删除凭证） */
export async function deleteReading(species: string, id: string, token: string): Promise<void> {
  await request(API_PATHS.record(species, id), { method: "DELETE", headers: { [DELETE_TOKEN_HEADER]: token } });
}
