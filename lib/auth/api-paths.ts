/**
 * 账号接口的路径与响应形状。**不依赖 zod、不引任何别的模块**：浏览器端的账号页只需要这些，
 * 从这里取就不会把校验器与 Better Auth 带进浏览器（与 lib/contracts/api-paths 同一个规矩）。
 *
 * 1. GET  /api/auth/session    当前登录状态（未登录也是 200，user 为 null）
 * 2. POST /api/auth/send-code  给手机号发验证码
 * 3. POST /api/auth/verify     校验验证码，成功即登录（没有账号会顺带注册）
 * 4. POST /api/auth/sign-out   退出登录
 * 5. POST /api/auth/delete-account  { confirm: true }  注销账号：账号、会话与名下所有结果一并删除，不可恢复
 *
 * 登录之后的「我的结果」：
 * 6. GET    /api/account/readings                      我名下的结果列表（新的在前）
 * 7. POST   /api/account/claim                         把本机记着的匿名结果（编号加删除凭证）认领到我名下
 * 8. DELETE /api/account/readings/{species}/{id}       删除我名下的一条结果（不需要删除凭证，换了设备也能删）
 *
 * 错误体与结果接口同形：{ error: { code, message } }，message 一律中文、可直接展示；code 见 ./errors。
 */
export const AUTH_PATHS = {
  session: "/api/auth/session",
  sendCode: "/api/auth/send-code",
  verify: "/api/auth/verify",
  signOut: "/api/auth/sign-out",
  deleteAccount: "/api/auth/delete-account",
  readings: "/api/account/readings",
  claim: "/api/account/claim",
  deleteReading: (species: string, id: string) => `/api/account/readings/${species}/${id}`,
} as const;

/** 一次最多认领几条：与本机最多记住的条数（components/api/local.ts 的 MAX_KEPT）一致。 */
export const MAX_CLAIM_ITEMS = 20;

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
  /** 点数：没开为 null；开着但没登录时 balance 为 null。pending 与规则见 lib/credits/rules。 */
  credits: { balance: number | null; pending: boolean } | null;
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

/** 我名下的一条结果（列表用，不含盘面与解读）。 */
export interface ReadingSummary {
  id: string;
  species: string;
  status: "draft" | "ready";
  name: string;
  createdAt: string;
  expiresAt: string;
}

export interface ReadingListResponse {
  items: ReadingSummary[];
}

export interface ClaimItem {
  species: string;
  id: string;
  deleteToken: string;
}

/**
 * claimed：认领成功；already：本来就在我名下（重复认领不报错）；
 * taken：凭证对，但已经归了别的账号；gone：找不到、已过期或凭证不对（不区分，免得被拿来探测）。
 */
export type ClaimOutcome = "claimed" | "already" | "taken" | "gone";

export interface ClaimResultItem {
  id: string;
  outcome: ClaimOutcome;
}

export interface ClaimResponse {
  results: ClaimResultItem[];
}
