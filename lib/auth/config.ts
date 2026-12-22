/**
 * 账号配置：从环境变量读取并校验。错误只列变量名，不回显值（与 lib/platform/config.ts 同一个规矩）。
 *
 * - AUTH_METHODS：开启的登录方式，逗号分隔。目前只有 phone（手机号验证码）；缺省 phone；写 none 或留空关闭账号功能。
 * - AUTH_REQUIRE_LOGIN：起盘、照片识别、生成解读是否要先登录，缺省 1；设 0 则不登录也能用。账号功能关闭时本项无效。
 * - AUTH_SECRET：会话签名密钥，至少 32 个字符。不设时由服务自己生成并存在库里（重启不变），本机跑不用管；
 *   SITE_URL 是 https（站点是对外的）时必须设置：密钥和账号数据同库的话，库一泄露就能伪造任何人的登录。
 * - AUTH_SESSION_DAYS：登录有效天数，缺省 30。
 * - SMS_PROVIDER：短信通道，目前只有 fake（假实现，不真发短信）。
 * - SMS_FAKE_ECHO：假实现是否把验证码打印到服务端终端（缺省：非 production 才打印）。
 * - SMS_FAKE_OUTBOX：假实现把验证码追加写到这个文件（每行一个 JSON），e2e 用它取验证码。
 * - SMS_COOLDOWN_SEC、SMS_PER_PHONE_DAILY、SMS_PER_CLIENT_HOURLY、SMS_PER_CLIENT_DAILY、SMS_CLIENT_PHONES_DAILY、
 *   SMS_DAILY_BUDGET、AUTH_VERIFY_PER_CLIENT_HOURLY：短信防刷的各道闸，含义与缺省见 docs/auth.md；0 为不限（冷却 0 为不冷却）。
 * - SITE_URL：站点地址；https 开头时会话 cookie 带 Secure。与分享卡共用同一个变量。
 */
export const AUTH_METHOD_IDS = ["phone"] as const;
export type AuthMethodId = (typeof AUTH_METHOD_IDS)[number];

export const SMS_PROVIDER_IDS = ["fake"] as const;
export type SmsProviderId = (typeof SMS_PROVIDER_IDS)[number];

export class AuthConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`账号配置有误：\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    this.name = "AuthConfigError";
  }
}

/** 短信防刷的各道闸。0 表示不限。 */
export interface AuthLimits {
  /** 同一个号码两次发码之间至少隔多少秒。 */
  cooldownSec: number;
  /** 同一个号码每天（上海日历日）最多发几条。 */
  perPhoneDaily: number;
  /** 同一个请求方每小时、每天最多发几条。 */
  perClientHourly: number;
  perClientDaily: number;
  /** 同一个请求方每天最多给几个不同的号码发码（防「一个来源轮着刷别人的号」）。 */
  clientPhonesDaily: number;
  /** 全站每天最多发几条：短信花钱，这是熔断，用完当天不再发。 */
  dailyBudget: number;
  /** 同一个请求方每小时最多校验几次。 */
  verifyPerClientHourly: number;
}

export interface AuthConfig {
  /** 开启的登录方式；空数组表示账号功能关闭。 */
  methods: AuthMethodId[];
  /** 起盘、照片识别、生成解读是否要先登录（账号功能关闭时无效）。 */
  requireLogin: boolean;
  /** 显式配置的会话密钥；null 表示由服务自己生成并存库。 */
  secret: string | null;
  siteUrl: string | null;
  sessionDays: number;
  limits: AuthLimits;
  sms: {
    provider: SmsProviderId;
    fakeEcho: boolean;
    fakeOutbox: string | null;
  };
}

type Env = Record<string, string | undefined>;

const str = (v: string | undefined): string | undefined => {
  const t = v?.trim();
  return t ? t : undefined;
};

export const MIN_SECRET_LENGTH = 32;

export function loadAuthConfig(env: Env = process.env): AuthConfig {
  const problems: string[] = [];

  const rawMethods = env.AUTH_METHODS === undefined ? "phone" : env.AUTH_METHODS.trim();
  const methods: AuthMethodId[] = [];
  if (rawMethods !== "" && rawMethods.toLowerCase() !== "none") {
    for (const part of rawMethods.split(",").map((s) => s.trim()).filter(Boolean)) {
      if ((AUTH_METHOD_IDS as readonly string[]).includes(part)) {
        if (!methods.includes(part as AuthMethodId)) methods.push(part as AuthMethodId);
      } else {
        problems.push(`AUTH_METHODS 里的 ${JSON.stringify(part.slice(0, 20))} 不认识，目前只支持 ${AUTH_METHOD_IDS.join("、")}`);
      }
    }
  }

  const secret = str(env.AUTH_SECRET) ?? null;
  if (secret !== null && secret.length < MIN_SECRET_LENGTH) problems.push(`AUTH_SECRET 至少 ${MIN_SECRET_LENGTH} 个字符`);

  const siteRaw = str(env.SITE_URL);
  let siteUrl: string | null = null;
  if (siteRaw !== undefined) {
    try {
      const u = new URL(siteRaw);
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("protocol");
      siteUrl = u.origin;
    } catch {
      problems.push("SITE_URL 不是合法的 http 或 https 地址");
    }
  }

  if (methods.length > 0 && secret === null && siteUrl?.startsWith("https://")) {
    problems.push(`SITE_URL 是 https 时必须设置 AUTH_SECRET（至少 ${MIN_SECRET_LENGTH} 个字符的随机串）`);
  }

  const daysRaw = str(env.AUTH_SESSION_DAYS);
  let sessionDays = 30;
  if (daysRaw !== undefined) {
    const n = Number(daysRaw);
    if (!Number.isInteger(n) || n < 1 || n > 365) problems.push("AUTH_SESSION_DAYS 必须是 1 到 365 之间的整数");
    else sessionDays = n;
  }

  // 变量名写成 env.X 的形式传进来（scripts/check-env-example.mjs 按这个写法核对 .env.example）
  const limit = (name: string, value: string | undefined, fallback: number, max: number): number => {
    const raw = str(value);
    if (raw === undefined) return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > max) {
      problems.push(`${name} 必须是 0 到 ${max} 之间的整数`);
      return fallback;
    }
    return n;
  };
  const limits: AuthLimits = {
    cooldownSec: limit("SMS_COOLDOWN_SEC", env.SMS_COOLDOWN_SEC, 60, 3600),
    perPhoneDaily: limit("SMS_PER_PHONE_DAILY", env.SMS_PER_PHONE_DAILY, 8, 1000),
    perClientHourly: limit("SMS_PER_CLIENT_HOURLY", env.SMS_PER_CLIENT_HOURLY, 10, 10_000),
    perClientDaily: limit("SMS_PER_CLIENT_DAILY", env.SMS_PER_CLIENT_DAILY, 30, 100_000),
    clientPhonesDaily: limit("SMS_CLIENT_PHONES_DAILY", env.SMS_CLIENT_PHONES_DAILY, 5, 1000),
    dailyBudget: limit("SMS_DAILY_BUDGET", env.SMS_DAILY_BUDGET, 2000, 10_000_000),
    verifyPerClientHourly: limit("AUTH_VERIFY_PER_CLIENT_HOURLY", env.AUTH_VERIFY_PER_CLIENT_HOURLY, 60, 100_000),
  };

  const providerRaw = str(env.SMS_PROVIDER) ?? "fake";
  if (!(SMS_PROVIDER_IDS as readonly string[]).includes(providerRaw)) problems.push(`SMS_PROVIDER 只能是 ${SMS_PROVIDER_IDS.join("、")}`);

  const echoRaw = str(env.SMS_FAKE_ECHO);
  if (echoRaw !== undefined && !["0", "1"].includes(echoRaw)) problems.push("SMS_FAKE_ECHO 只能是 0 或 1");
  const fakeEcho = echoRaw === undefined ? env.NODE_ENV !== "production" : echoRaw === "1";

  const requireRaw = str(env.AUTH_REQUIRE_LOGIN);
  if (requireRaw !== undefined && !["0", "1"].includes(requireRaw)) problems.push("AUTH_REQUIRE_LOGIN 只能是 0 或 1");

  if (problems.length > 0) throw new AuthConfigError(problems);

  return {
    methods,
    requireLogin: requireRaw !== "0",
    secret,
    siteUrl,
    sessionDays,
    limits,
    sms: { provider: providerRaw as SmsProviderId, fakeEcho, fakeOutbox: str(env.SMS_FAKE_OUTBOX) ?? null },
  };
}
