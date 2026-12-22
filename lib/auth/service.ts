import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Clock } from "@/lib/contracts";
import { withDurableWrites } from "@/lib/platform/sqlite";
import { betterAuth } from "better-auth";
import { phoneNumber } from "better-auth/plugins/phone-number";
import { CODE_LENGTH, type AccountUser, type SendCodeResponse } from "./api-paths";
import type { AuthConfig, AuthMethodId } from "./config";
import { AuthError, isAuthError } from "./errors";
import { maskPhone, normalizePhone } from "./phone";
import { createAuthGuard, type AuthGuard } from "./sms-guard";
import type { SmsSender } from "./sms";

/**
 * 账号服务：把 Better Auth（MIT）包成我们自己的几个动作。
 *
 * 为什么不直接把它的 HTTP 处理器挂出去：它自带几十个接口（密码登录、改号码、密码重置……），
 * 我们只要「发验证码、校验登录、取会话、退出」四个。这里只调它的服务端 API（auth.api.*），
 * 路由、错误体、请求体上限、来源检查都在我们这一侧，暴露面是我们自己写的四个路由，别的路径根本不存在。
 *
 * 登录方式可插拔：AUTH_METHODS 列出开启的方式，每种方式贡献一组 Better Auth 插件（见 buildPlugins）；
 * 目前只有手机号验证码。以后加别的方式，在 AuthMethodId 里加一项、在 buildPlugins 里加一支即可。
 */

export interface SendContext {
  /** 请求方标识（已哈希），防刷用（短信防刷在 sms-guard）。 */
  client: string;
}

export interface VerifyContext {
  client: string;
  headers: Headers;
}

/** 带回浏览器的 Set-Cookie 行（登录、续期、退出时会有）。 */
export interface WithCookies<T> {
  value: T;
  setCookie: string[];
}

export interface AuthService {
  readonly enabled: boolean;
  readonly methods: readonly AuthMethodId[];
  sendCode(phoneRaw: string, ctx: SendContext): Promise<SendCodeResponse>;
  verifyCode(phoneRaw: string, code: string, ctx: VerifyContext): Promise<WithCookies<AccountUser>>;
  /** 未登录返回 null；会话快过期时会带续期的 Set-Cookie。 */
  getSession(headers: Headers): Promise<WithCookies<AccountUser> | null>;
  signOut(headers: Headers): Promise<string[]>;
  /**
   * 注销账号：删掉 user 行，会话、登录凭据与名下的结果随外键级联一并删除，返回清 cookie 的 Set-Cookie。
   * 没登录抛 unauthorized。手机号随用户行一起没了（验证码标识是哈希，5 分钟内自己过期；防刷事件只有哈希，两天后清掉）。
   */
  deleteAccount(headers: Headers): Promise<string[]>;
  /** 清理过期的验证码、会话与防刷事件，返回清掉的行数；运行时的定时清理会调它。 */
  housekeep(now: Date): number;
}

export interface AuthLogger {
  info(event: string, fields?: Record<string, unknown>): void;
  warn(event: string, fields?: Record<string, unknown>): void;
  error(event: string, fields?: Record<string, unknown>): void;
}

export interface AuthDeps {
  db: DatabaseSync;
  config: AuthConfig;
  sms: SmsSender;
  log: AuthLogger;
  clock: Clock;
  /** 防刷闸；不传就按 config.limits 建一个落在同一个库里的（测试要替换时才传）。 */
  guard?: AuthGuard;
}

/** 验证码有效期（秒）与重发间隔（秒）。重发间隔由防刷模块强制，这里只是告诉前端。 */
export const CODE_EXPIRES_IN_SEC = 300;
export const CODE_RESEND_AFTER_SEC = 60;
/** 同一个验证码最多输错几次，之后作废。 */
export const CODE_MAX_ATTEMPTS = 3;

const SECRET_NAME = "auth_secret";

/** 会话签名密钥：显式配置优先；否则取库里存的，没有就生成一份存进去（重启不变）。 */
export function resolveSecret(db: DatabaseSync, config: AuthConfig): string {
  if (config.secret) return config.secret;
  const row = db.prepare("SELECT value FROM app_secrets WHERE name = ?").get(SECRET_NAME) as { value: string } | undefined;
  if (row) return row.value;
  const fresh = randomBytes(32).toString("base64url");
  db.prepare("INSERT OR IGNORE INTO app_secrets (name, value) VALUES (?, ?)").run(SECRET_NAME, fresh);
  return (db.prepare("SELECT value FROM app_secrets WHERE name = ?").get(SECRET_NAME) as { value: string }).value;
}

/** 一个什么都不做的服务：账号功能关闭时用，所有动作都报 auth_disabled，取会话返回 null。 */
export function createDisabledAuth(): AuthService {
  const off = (): never => {
    throw new AuthError("auth_disabled");
  };
  return {
    enabled: false,
    methods: [],
    sendCode: async () => off(),
    verifyCode: async () => off(),
    getSession: async () => null,
    signOut: async () => off(),
    deleteAccount: async () => off(),
    housekeep: () => 0,
  };
}

/** Better Auth 的 APIError 在打包后不一定是同一个类，只按形状认：有 statusCode 与 body.code。 */
function betterAuthCode(e: unknown): string | null {
  const body = (e as { body?: { code?: unknown } } | null)?.body;
  return typeof body?.code === "string" ? body.code : null;
}

function translateError(e: unknown, log: AuthLogger, where: string): AuthError {
  if (isAuthError(e)) return e;
  switch (betterAuthCode(e)) {
    case "INVALID_OTP":
      return new AuthError("invalid_code");
    case "OTP_EXPIRED":
    case "OTP_NOT_FOUND":
      return new AuthError("code_expired");
    case "TOO_MANY_ATTEMPTS":
      return new AuthError("too_many_attempts");
    case "INVALID_PHONE_NUMBER":
      return new AuthError("invalid_phone");
  }
  log.error("auth.unexpected", { where, message: e instanceof Error ? e.message : String(e) });
  return new AuthError("internal");
}

/** 手机号登录给没有邮箱的用户占位用的邮箱：只与号码哈希有关，不含号码本身，域名是保留的 .invalid。 */
function placeholderEmail(phone: string): string {
  return `u-${createHash("sha256").update(phone).digest("hex").slice(0, 24)}@phone.invalid`;
}

function toAccountUser(user: { id: string; phoneNumber?: string | null; createdAt: Date | string }): AccountUser {
  return {
    id: user.id,
    phoneMasked: maskPhone(user.phoneNumber ?? ""),
    createdAt: new Date(user.createdAt).toISOString(),
  };
}

export function createAuthService(deps: AuthDeps): AuthService {
  const { db, config, sms, log, clock } = deps;
  if (config.methods.length === 0) return createDisabledAuth();
  const secret = resolveSecret(db, config);
  const guard = deps.guard ?? createAuthGuard(db, config.limits, secret);

  const sendOTP = async ({ phoneNumber: phone, code }: { phoneNumber: string; code: string }): Promise<void> => {
    try {
      await sms.send({ phone, code });
    } catch (e) {
      // 日志里没有号码和验证码，只记通道与原因
      log.error("sms.send_failed", { provider: sms.provider, message: e instanceof Error ? e.message : String(e) });
      throw new AuthError("sms_failed");
    }
  };

  /** 每种登录方式贡献的 Better Auth 插件。 */
  const buildPlugins = () =>
    config.methods.flatMap((method) => {
      switch (method) {
        case "phone":
          return [
            phoneNumber({
              otpLength: CODE_LENGTH,
              expiresIn: CODE_EXPIRES_IN_SEC,
              allowedAttempts: CODE_MAX_ATTEMPTS,
              // 号码在进到这里之前已经规范化；这里再校验一次，防止别处漏过
              phoneNumberValidator: (p) => normalizePhone(p) === p,
              sendOTP,
              // 验证成功时没有账号就注册一个：手机号验证码登录与注册是同一个动作
              signUpOnVerification: { getTempEmail: placeholderEmail, getTempName: () => "手机用户" },
            }),
          ];
      }
    });

  const secure = config.siteUrl?.startsWith("https://") === true;
  const auth = betterAuth({
    secret,
    // 直接调 auth.api 不需要它；给个固定值只是让 Better Auth 不在启动时抱怨没设
    baseURL: config.siteUrl ?? "http://localhost:3000",
    database: db,
    telemetry: { enabled: false },
    // 限流由我们自己做（用同一套可信代理地址与同一份计数表，见 sms-guard），不另开一套
    rateLimit: { enabled: false },
    // 不记 IP：库里没有 IP 原文是这个站的底线
    advanced: {
      ipAddress: { disableIpTracking: true },
      cookiePrefix: "maoxiang",
      useSecureCookies: secure,
    },
    session: { expiresIn: config.sessionDays * 24 * 3600, updateAge: 24 * 3600 },
    // 手机验证码的标识（含号码）在库里存哈希，验证码本身只活 5 分钟、输错 3 次作废
    verification: { storeIdentifier: "hashed" },
    databaseHooks: {
      session: {
        create: {
          // 登录设备的 UA 也不留（IP 已经不记了）
          before: async (session) => ({ data: { ...session, userAgent: null, ipAddress: null } }),
        },
      },
    },
    plugins: buildPlugins(),
  });

  const rejectBadPhone = (raw: string): string => {
    const phone = normalizePhone(raw);
    if (phone === null) throw new AuthError("invalid_phone");
    return phone;
  };

  const service: AuthService = {
    enabled: true,
    methods: config.methods,

    async sendCode(phoneRaw, ctx) {
      const phone = rejectBadPhone(phoneRaw);
      // 防刷闸在发之前过；放行即记账，发送失败也不退（见 sms-guard.ts）
      const verdict = guard.admitSend(phone, ctx.client, clock.now());
      if (!verdict.ok) {
        log.warn("auth.send_denied", { reason: verdict.reason, retryAfterSec: verdict.retryAfterSec });
        throw new AuthError("rate_limited", verdict.message, verdict.retryAfterSec);
      }
      try {
        await auth.api.sendPhoneNumberOTP({ body: { phoneNumber: phone }, headers: new Headers() });
      } catch (e) {
        throw translateError(e, log, "sendCode");
      }
      log.info("auth.code_sent", { phoneMasked: maskPhone(phone), provider: sms.provider });
      return { ok: true, resendAfterSec: CODE_RESEND_AFTER_SEC, expiresInSec: CODE_EXPIRES_IN_SEC };
    },

    async verifyCode(phoneRaw, code, ctx) {
      const phone = rejectBadPhone(phoneRaw);
      if (!new RegExp(`^\\d{${CODE_LENGTH}}$`).test(code)) throw new AuthError("invalid_code");
      const verdict = guard.admitVerify(ctx.client, clock.now());
      if (!verdict.ok) {
        log.warn("auth.verify_denied", { reason: verdict.reason, retryAfterSec: verdict.retryAfterSec });
        throw new AuthError("rate_limited", verdict.message, verdict.retryAfterSec);
      }
      try {
        const res = await auth.api.verifyPhoneNumber({
          // 只传号码与验证码：多余字段（updatePhoneNumber、disableSession、附加字段）一律不让外部带
          body: { phoneNumber: phone, code },
          headers: ctx.headers,
          returnHeaders: true,
        });
        const user = res.response?.user;
        if (!user) throw new AuthError("internal");
        log.info("auth.signed_in", { phoneMasked: maskPhone(phone) });
        return { value: toAccountUser(user), setCookie: res.headers.getSetCookie() };
      } catch (e) {
        throw translateError(e, log, "verifyCode");
      }
    },

    async getSession(headers) {
      // 请求里没有会话 cookie（匿名用户占绝大多数）就不用查库
      if (!(headers.get("cookie") ?? "").includes("session_token")) return null;
      try {
        const res = await auth.api.getSession({ headers, returnHeaders: true });
        const user = res.response?.user;
        if (!user) return null;
        return { value: toAccountUser(user), setCookie: res.headers.getSetCookie() };
      } catch (e) {
        log.warn("auth.session_failed", { message: e instanceof Error ? e.message : String(e) });
        return null;
      }
    },

    async signOut(headers) {
      try {
        const res = await auth.api.signOut({ headers, returnHeaders: true });
        return res.headers.getSetCookie();
      } catch (e) {
        throw translateError(e, log, "signOut");
      }
    },

    async deleteAccount(headers) {
      const session = await service.getSession(headers);
      if (!session) throw new AuthError("unauthorized");
      // 先退出拿到清 cookie 的头（会话行还在时才能退），再删用户
      const cleared = await service.signOut(headers);
      const removed = withDurableWrites(db, () => Number(db.prepare(`DELETE FROM "user" WHERE id = ?`).run(session.value.id).changes));
      if (removed === 0) throw new AuthError("unauthorized");
      log.info("auth.account_deleted", {});
      return cleared;
    },

    housekeep(now) {
      const iso = now.toISOString();
      const expiredCodes = Number(db.prepare("DELETE FROM verification WHERE expiresAt < ?").run(iso).changes);
      const expiredSessions = Number(db.prepare(`DELETE FROM "session" WHERE expiresAt < ?`).run(iso).changes);
      return expiredCodes + expiredSessions + guard.purge(now);
    },
  };
  return service;
}
