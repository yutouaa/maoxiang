/**
 * 点数的规则与对外形状（用户 12-22、12-23 定）。**不引任何别的模块**：浏览器端直接从这里取常量，不会把服务端代码带进去。
 *
 * - 1 次解读 = 10 点，账本只记整数；
 * - 新账号送 15 点，同一个手机号只送一次；
 * - 3.99 元到账 27 点（支付还没接，先把数字放在这里）；
 * - 只有拿到完整的 AI 解读才算用掉，失败、降级成简版、没看到正文就断开都退回；
 * - 看到了 AI 写的正文再断开的，每个账号每天只退一次；不退的那次算付过，同一份结果再生成不另扣（12-24）。
 */
export const READING_COST = 10;
export const SIGNUP_GRANT = 15;
export const TOP_UP = { yuan: "3.99", points: 27 } as const;

/** signup 新账号赠送；purchase 充值；reading 生成解读；refund 退回；adjust 人工调整。 */
export const CREDIT_KINDS = ["signup", "purchase", "reading", "refund", "adjust"] as const;
export type CreditKind = (typeof CREDIT_KINDS)[number];

/** GET /api/account/credits：我的余额与最近的明细（新的在前）。要登录；没开点数时 404。 */
export const CREDITS_PATH = "/api/account/credits";
/** 明细最多给几条。 */
export const MAX_CREDIT_ENTRIES = 50;

export interface CreditEntry {
  id: number;
  kind: CreditKind;
  /** 正数是到账，负数是扣掉。 */
  delta: number;
  /** 这一笔之后的余额。 */
  balanceAfter: number;
  at: string;
  /** 这一笔对应的那份结果里的名字；与结果无关、或结果已删除时为 null。 */
  petName: string | null;
}

export interface CreditsResponse {
  balance: number;
  /** 有一笔扣了还没结：正在写，或刚断开马上要退。过一会儿再问一次才是定数。 */
  pending: boolean;
  entries: CreditEntry[];
}

/** 余额还够几次解读。 */
export function readingsLeft(balance: number): number {
  return Math.max(0, Math.floor(balance / READING_COST));
}
