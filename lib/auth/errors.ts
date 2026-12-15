/**
 * 账号接口的错误。形状与结果接口一致（{ error: { code, message } }），码表单独一份：
 * 这是账号接口自己的约定，不进 lib/contracts（那里只管 /api/{species}/… 这条主流程）。
 * 不用 instanceof 判断（打包后同一个类可能有多份），用 isAuthError，与 isContractError 同理。
 */
export const AUTH_ERROR_CODES = [
  "auth_disabled", // 账号功能没开
  "invalid_input", // 请求体不对
  "invalid_phone", // 手机号格式不对
  "invalid_code", // 验证码不对
  "code_expired", // 验证码过期或还没获取
  "too_many_attempts", // 同一个验证码输错太多次
  "rate_limited", // 获取验证码或校验太频繁（带 Retry-After）
  "unauthorized", // 没登录
  "forbidden", // 来源不对（跨站请求）
  "sms_failed", // 短信通道发送失败
  "internal", // 未预期的服务端错误
] as const;
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];

export const AUTH_ERROR_STATUS: Record<AuthErrorCode, number> = {
  auth_disabled: 404,
  invalid_input: 400,
  invalid_phone: 400,
  invalid_code: 400,
  code_expired: 400,
  too_many_attempts: 429,
  rate_limited: 429,
  unauthorized: 401,
  forbidden: 403,
  sms_failed: 502,
  internal: 500,
};

/** 默认的中文提示：可直接展示，不含内部细节。 */
export const AUTH_ERROR_MESSAGES: Record<AuthErrorCode, string> = {
  auth_disabled: "账号功能暂未开放",
  invalid_input: "请求内容不对，请检查后再试",
  invalid_phone: "请输入正确的 11 位手机号",
  invalid_code: "验证码不对，请重新输入",
  code_expired: "验证码已失效，请重新获取",
  too_many_attempts: "输错次数太多了，请重新获取验证码",
  rate_limited: "操作太频繁了，请稍后再试",
  unauthorized: "请先登录",
  forbidden: "请求来源不被允许",
  sms_failed: "短信暂时发不出去，请稍后再试",
  internal: "服务出了点问题，请稍后再试",
};

export class AuthError extends Error {
  /** 品牌标记，见文件头。 */
  readonly isAuthError = true as const;
  constructor(
    public readonly code: AuthErrorCode,
    message: string = AUTH_ERROR_MESSAGES[code],
    /** 限流时建议等待的秒数，路由转成 Retry-After 头。 */
    public readonly retryAfterSec?: number,
  ) {
    super(message);
    this.name = "AuthError";
  }
  get status(): number {
    return AUTH_ERROR_STATUS[this.code];
  }
}

export function isAuthError(e: unknown): e is AuthError {
  return (
    typeof e === "object" &&
    e !== null &&
    (e as { isAuthError?: unknown }).isAuthError === true &&
    typeof (e as { code?: unknown }).code === "string"
  );
}
