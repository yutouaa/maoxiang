/**
 * 请求准入、成本控制与点数的接口。编排层只依赖这三个接口；真实实现在 limits.ts、budget.ts 与 lib/credits，
 * 这里给不限流、不收点数的空实现，供单元测试与未配置时使用。
 */

/** create 起盘，photo 照片识别，reading 生成解读，edit 手改特征。 */
export type AdmitKind = "create" | "photo" | "reading" | "edit";

export interface AdmitContext {
  /** 请求方标识（已哈希的 IP 摘要），只用于计数，不进日志原文。 */
  client: string;
  /** 登录的账号；给了就按账号再记一道数，换网络地址绕不过去。 */
  account?: string | null;
}

export type Admission = { ok: true; release(): void } | { ok: false; retryAfterSec: number };

export interface RequestGuard {
  /** 通过则返回 release，请求结束（含流结束、取消）时必须调用；不通过给出建议的等待秒数。 */
  admit(kind: AdmitKind, ctx: AdmitContext): Admission;
}

export interface BudgetBreaker {
  /** 今日模型用量是否已超预算：超了之后解读直接走规则版，照片质检失败即关闭。 */
  tripped(now: Date): boolean;
  /** 记一次模型用量（token 数）；未知用量传 0。 */
  record(tokens: number, now: Date): void;
}

/** 点数。不够时抛 CreditError（lib/credits），路由外壳翻成 402。 */
export interface CreditGate {
  /**
   * 起盘、生成解读之前问一次：余额够不够一次解读，不够就抛，不扣。
   * 给了 readingId 时，这份结果已经扣过、还没写完的也算够。
   */
  requireEnough(userId: string | null, readingId?: string): void;
  /** 生成解读之前扣一次；这份结果上次扣了没写完的，接着用、不再扣。 */
  charge(userId: string | null, readingId: string): void;
  /** 结账：delivered 为真（拿到完整的 AI 解读）算用掉，否则退回。没扣过、已经结过的什么都不做，可以重复调。 */
  settle(readingId: string, delivered: boolean): void;
  /**
   * 结账的另一种：已经看到 AI 写的正文、没等写完就断开了。每个账号每天只退一次；不退的那次算付过，
   * 同一份结果再生成不另扣。不限次数地退，就能反复「看完就断开」，一点不花。
   */
  settleCut(readingId: string): void;
}

export const openCredits: CreditGate = { requireEnough() {}, charge() {}, settle() {}, settleCut() {} };
export const openGuard: RequestGuard = { admit: () => ({ ok: true, release() {} }) };
export const openBudget: BudgetBreaker = { tripped: () => false, record() {} };
