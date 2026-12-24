import { z } from "zod";

/**
 * 错误码表。HTTP 状态是约定值；流内 `error` 事件用同一组 code。
 * 验收：模型 500、超时、JSON 非法、审核失败、限流、预算超都不会变成 5xx，
 * 它们返回「盘面加条文加降级标记」（见 degraded 事件与 ReadingJSON.generatedBy），不走这张表里的 5xx。
 */
export const ERROR_CODES = [
  "invalid_input", // 请求体不符合契约，或违反输入规则（未来日期等）
  "unknown_species", // 物种不存在或未启用
  "not_found", // 记录不存在、已删除或已过期
  "forbidden", // 不是起盘的人，或删除凭证不对
  "conflict", // 状态不允许：如解读正在生成
  "invalid_features", // 特征名或取值不在该物种的词表里
  "photo_too_large", // 照片超过大小上限
  "photo_unreadable", // 照片无法解码
  "rate_limited", // IP 日限或全局并发限（带 Retry-After）
  "internal", // 未预期的服务端错误
] as const;
export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  invalid_input: 400,
  unknown_species: 404,
  not_found: 404,
  forbidden: 403,
  conflict: 409,
  invalid_features: 400,
  photo_too_large: 413,
  photo_unreadable: 422,
  rate_limited: 429,
  internal: 500,
};

/** 错误信息一律中文，可直接展示，不含内部细节。 */
export const errorBodySchema = z.strictObject({
  code: errorCodeSchema,
  message: z.string().min(1),
});
export type ErrorBody = z.infer<typeof errorBodySchema>;

/** 非流式接口的错误响应：{ error: { code, message } }。 */
export const apiErrorSchema = z.strictObject({ error: errorBodySchema });
export type ApiError = z.infer<typeof apiErrorSchema>;

export class ContractError extends Error {
  /** 品牌标记：打包后同一个模块可能在不同 chunk 里各有一份，类不再是同一个，instanceof 会失灵，用 isContractError 判断。 */
  readonly isContractError = true as const;
  constructor(
    public readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ContractError";
  }
}

/**
 * 判断是不是 ContractError（含子类）。不要对 ContractError 用 instanceof：
 * Next 生产构建会把本模块打进多个 chunk，编排器抛出的类与路由里认的类可能不是同一个（实测会让所有契约错误变成 500）。
 */
export function isContractError(e: unknown): e is ContractError {
  return (
    typeof e === "object" &&
    e !== null &&
    (e as { isContractError?: unknown }).isContractError === true &&
    typeof (e as { code?: unknown }).code === "string"
  );
}
