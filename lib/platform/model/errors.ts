import { ModelError, isModelError, type ModelErrorCode } from "@/lib/contracts";

/** 适配器内部用的错误：带是否可重试、结束原因。对外仍是 ModelError。 */
export class ModelCallError extends ModelError {
  constructor(
    code: ModelErrorCode,
    message: string,
    public readonly retriable: boolean,
    status?: number,
    reasoningTokens?: number | null,
    public readonly finishReason?: string | null,
  ) {
    super(code, message, status, reasoningTokens);
    this.name = "ModelError";
  }
}

/** 把 HTTP 状态映射成错误。消息只写状态与脱敏后的服务端说明，不含请求内容、不含密钥。 */
export function httpStatusError(status: number, serverMessage: string | undefined): ModelCallError {
  const tail = serverMessage ? `（服务返回：${serverMessage}）` : "";
  if (status === 404) return new ModelCallError("not_found", `模型或接口地址不存在${tail}`, false, status);
  if (status === 429) return new ModelCallError("rate_limited", `模型服务限流${tail}`, true, status);
  if (status === 401 || status === 403) {
    return new ModelCallError("http_error", `模型服务拒绝了请求，密钥无效或无权限${tail}`, false, status);
  }
  const retriable = status >= 500 || status === 408 || status === 425;
  return new ModelCallError("http_error", `模型服务返回 HTTP ${status}${tail}`, retriable, status);
}

export function isRetriable(err: unknown): boolean {
  return (err as { retriable?: unknown } | null)?.retriable === true;
}

export function toModelError(err: unknown): ModelError {
  if (isModelError(err)) return err as ModelError;
  const message = err instanceof Error ? err.message : String(err);
  return new ModelCallError("http_error", `请求模型时出现网络错误：${message}`, true);
}
