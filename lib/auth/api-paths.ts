/**
 * 账号接口的路径与响应形状。**不依赖 zod、不引任何别的模块**：浏览器端的账号页只需要这些，
 * 从这里取就不会把校验器与 Better Auth 带进浏览器（与 lib/contracts/api-paths 同一个规矩）。
 *
 * 1. GET  /api/auth/session    当前登录状态（未登录也是 200，user 为 null）
 * 2. POST /api/auth/send-code  给手机号发验证码
 * 3. POST /api/auth/verify     校验验证码，成功即登录（没有账号会顺带注册）
 * 4. POST /api/auth/sign-out   退出登录
 *
 * 错误体与结果接口同形：{ error: { code, message } }，message 一律中文、可直接展示；code 见 ./errors。
 */
export const AUTH_PATHS = {
  session: "/api/auth/session",
  sendCode: "/api/auth/send-code",
  verify: "/api/auth/verify",
  signOut: "/api/auth/sign-out",
} as const;

/** 验证码位数（Better Auth 手机号插件的缺省值，页面上的输入框按它限长）。 */
export const CODE_LENGTH = 6;

/** 对外展示的账号：手机号只给打码后的样子，完整号码不出服务端。 */
export interface AccountUser {
  id: string;
  /** 如 138****8000 */
  phoneMasked: string;
  createdAt: string;
}

export interface SessionResponse {
  /** 账号功能是否开启（AUTH_METHODS 为空则关闭）。 */
  enabled: boolean;
  /** 已开启的登录方式。 */
  methods: string[];
  user: AccountUser | null;
}

export interface SendCodeResponse {
  ok: true;
  /** 多少秒后可以重新获取。 */
  resendAfterSec: number;
  /** 验证码多少秒后失效。 */
  expiresInSec: number;
}

export interface VerifyResponse {
  user: AccountUser;
}
