/** 前端调用后端时抛出的错误：message 可直接展示给用户（中文） */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    /** 限流时服务端给的建议等待秒数（Retry-After），没有就是 undefined。 */
    readonly retryAfterSec?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const NETWORK_ERROR_MESSAGE = "网络不通，请检查网络后再试。";
export const TIMEOUT_ERROR_MESSAGE = "请求超时了，请检查网络后再试。";
export const UNKNOWN_ERROR_MESSAGE = "出了点问题，请稍后再试。";

/** 响应体不是我们的错误 JSON（比如前面的代理直接回了 HTML）时，按状态码给一句能看懂的话 */
const STATUS_FALLBACK_MESSAGES: Record<number, string> = {
  413: "内容太大了，请压缩后再试。",
  429: "请求有点频繁，请稍后再试。",
};

/** 从响应里取 { error: { code, message } }；取不到就用状态码兜底 */
export async function readApiError(res: Response): Promise<ApiError> {
  let code = `http_${res.status}`;
  let message = STATUS_FALLBACK_MESSAGES[res.status] ?? (res.status >= 500 ? "服务暂时不可用，请稍后再试。" : UNKNOWN_ERROR_MESSAGE);
  try {
    const body = (await res.json()) as { error?: { code?: unknown; message?: unknown } };
    if (typeof body.error?.code === "string") code = body.error.code;
    if (typeof body.error?.message === "string" && body.error.message) message = body.error.message;
  } catch {
    // 响应体不是 JSON：保留兜底文字
  }
  const retryAfter = Number(res.headers.get("retry-after"));
  return new ApiError(code, message, res.status, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined);
}

/** 把 fetch 抛出的异常（断网、被中止）转成可展示的 ApiError */
export function asApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  return new ApiError("network", NETWORK_ERROR_MESSAGE, 0);
}
