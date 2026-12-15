/**
 * 账号配置：从环境变量读取并校验。错误只列变量名，不回显值（与 lib/platform/config.ts 同一个规矩）。
 *
 * - AUTH_METHODS：开启的登录方式，逗号分隔。目前只有 phone（手机号验证码）；缺省 phone；写 none 或留空关闭账号功能。
 * - AUTH_SECRET：会话签名密钥，至少 32 个字符。不设时由服务自己生成并存在库里（重启不变），本机跑不用管；
 *   上线、多实例时必须显式设置（那是部署的事，这里只保证有这个口子）。
 * - AUTH_SESSION_DAYS：登录有效天数，缺省 30。
 * - SMS_PROVIDER：短信通道，目前只有 fake（假实现，不真发短信）。
 * - SMS_FAKE_ECHO：假实现是否把验证码打印到服务端终端（缺省：非 production 才打印）。
 * - SMS_FAKE_OUTBOX：假实现把验证码追加写到这个文件（每行一个 JSON），e2e 用它取验证码。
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

export interface AuthConfig {
  /** 开启的登录方式；空数组表示账号功能关闭。 */
  methods: AuthMethodId[];
  /** 显式配置的会话密钥；null 表示由服务自己生成并存库。 */
  secret: string | null;
  siteUrl: string | null;
  sessionDays: number;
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

  const daysRaw = str(env.AUTH_SESSION_DAYS);
  let sessionDays = 30;
  if (daysRaw !== undefined) {
    const n = Number(daysRaw);
    if (!Number.isInteger(n) || n < 1 || n > 365) problems.push("AUTH_SESSION_DAYS 必须是 1 到 365 之间的整数");
    else sessionDays = n;
  }

  const providerRaw = str(env.SMS_PROVIDER) ?? "fake";
  if (!(SMS_PROVIDER_IDS as readonly string[]).includes(providerRaw)) problems.push(`SMS_PROVIDER 只能是 ${SMS_PROVIDER_IDS.join("、")}`);

  const echoRaw = str(env.SMS_FAKE_ECHO);
  if (echoRaw !== undefined && !["0", "1"].includes(echoRaw)) problems.push("SMS_FAKE_ECHO 只能是 0 或 1");
  const fakeEcho = echoRaw === undefined ? env.NODE_ENV !== "production" : echoRaw === "1";

  if (problems.length > 0) throw new AuthConfigError(problems);

  return {
    methods,
    secret,
    siteUrl,
    sessionDays,
    sms: { provider: providerRaw as SmsProviderId, fakeEcho, fakeOutbox: str(env.SMS_FAKE_OUTBOX) ?? null },
  };
}
