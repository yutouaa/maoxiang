import { createHmac } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { dayKey, secondsUntilNextDay } from "@/lib/platform/sqlite";
import type { AuthLimits } from "./config";

/**
 * 验证码的防刷。短信是花钱的、也会骚扰到别人，所以发之前要过几道闸，全部落在 SQLite（重启不丢），
 * 判断与记账在同一段同步代码里完成，同一进程内不会有两个请求交错着都放行。
 *
 * 发码（admitSend）按顺序查，任何一道不过就拒绝、不记账：
 *   1 冷却        同一个号码两次之间至少隔 cooldownSec 秒
 *   2 号码日限    同一个号码每天最多 perPhoneDaily 条（防止骚扰某个号码）
 *   3 请求方小时限 同一个来源每小时最多 perClientHourly 条
 *   4 请求方日限  同一个来源每天最多 perClientDaily 条
 *   5 换号限      同一个来源每天最多给 clientPhonesDaily 个不同号码发码（防一个来源轮着刷别人的号）
 *   6 全站预算    全站每天最多 dailyBudget 条，用完当天不再发（花钱的熔断）
 * 都过了才记一笔。记账发生在真正发送之前：通道发送失败也不退这一笔，不然「让发送失败」就成了绕过限流的办法。
 *
 * 校验（admitVerify）：同一个来源每小时最多 verifyPerClientHourly 次，防止拿一个来源去扫很多号码的验证码。
 * 单个验证码的试错次数由 Better Auth 管（输错 3 次作废），再要新码要先过上面的发码闸。
 *
 * 号码只存带密钥的哈希（HMAC-SHA256，密钥是会话密钥），库里没有明文；请求方是已哈希的地址摘要。
 */
export type GuardVerdict =
  | { ok: true }
  | {
      ok: false;
      /** 哪一道闸拒绝的，写日志用（不含号码）。 */
      reason: "cooldown" | "phone_daily" | "client_hourly" | "client_daily" | "client_phones" | "budget" | "verify_hourly";
      retryAfterSec: number;
      /** 可直接展示的中文提示。 */
      message: string;
    };

export interface AuthGuard {
  admitSend(phone: string, client: string, now: Date): GuardVerdict;
  admitVerify(client: string, now: Date): GuardVerdict;
  /** 清掉两天前的事件，返回条数。 */
  purge(now: Date): number;
}

const HOUR_MS = 3600 * 1000;
const KEEP_MS = 2 * 24 * HOUR_MS;

const deny = (reason: Extract<GuardVerdict, { ok: false }>["reason"], retryAfterSec: number, message: string): GuardVerdict => ({
  ok: false,
  reason,
  retryAfterSec: Math.max(1, Math.ceil(retryAfterSec)),
  message,
});

export function createAuthGuard(db: DatabaseSync, limits: AuthLimits, secret: string): AuthGuard {
  const hashPhone = (phone: string): string => createHmac("sha256", secret).update(phone).digest("hex").slice(0, 32);

  const lastForPhone = db.prepare("SELECT at FROM auth_events WHERE kind = 'sms' AND phone_hash = ? ORDER BY at DESC LIMIT 1");
  const countPhoneDay = db.prepare("SELECT COUNT(*) AS n FROM auth_events WHERE kind = 'sms' AND phone_hash = ? AND day = ?");
  const clientWindow = db.prepare("SELECT COUNT(*) AS n, MIN(at) AS oldest FROM auth_events WHERE kind = ? AND client = ? AND at > ?");
  const countClientDay = db.prepare("SELECT COUNT(*) AS n FROM auth_events WHERE kind = 'sms' AND client = ? AND day = ?");
  const clientPhonesDay = db.prepare("SELECT COUNT(DISTINCT phone_hash) AS n FROM auth_events WHERE kind = 'sms' AND client = ? AND day = ?");
  const clientUsedPhone = db.prepare("SELECT 1 AS used FROM auth_events WHERE kind = 'sms' AND client = ? AND day = ? AND phone_hash = ? LIMIT 1");
  const countGlobalDay = db.prepare("SELECT COUNT(*) AS n FROM auth_events WHERE kind = 'sms' AND day = ?");
  const insert = db.prepare("INSERT INTO auth_events (kind, at, day, phone_hash, client) VALUES (?, ?, ?, ?, ?)");
  const purge = db.prepare("DELETE FROM auth_events WHERE at < ?");

  /** 窗口里最早的一条到期还要多久，就是该等多久。 */
  const waitForWindow = (oldest: string | null | undefined, now: Date): number =>
    oldest ? (new Date(oldest).getTime() + HOUR_MS - now.getTime()) / 1000 : 60;

  return {
    admitSend(phone, client, now) {
      const hash = hashPhone(phone);
      const day = dayKey(now);
      const nextDay = secondsUntilNextDay(now);

      if (limits.cooldownSec > 0) {
        const last = lastForPhone.get(hash) as { at: string } | undefined;
        if (last) {
          const wait = limits.cooldownSec - (now.getTime() - new Date(last.at).getTime()) / 1000;
          if (wait > 0) return deny("cooldown", wait, `验证码刚发过，请 ${Math.ceil(wait)} 秒后再获取`);
        }
      }
      if (limits.perPhoneDaily > 0 && (countPhoneDay.get(hash, day) as { n: number }).n >= limits.perPhoneDaily) {
        return deny("phone_daily", nextDay, "这个手机号今天获取验证码的次数已达上限，请明天再试");
      }
      if (limits.perClientHourly > 0) {
        const w = clientWindow.get("sms", client, new Date(now.getTime() - HOUR_MS).toISOString()) as { n: number; oldest: string | null };
        if (w.n >= limits.perClientHourly) return deny("client_hourly", waitForWindow(w.oldest, now), "当前网络获取验证码太频繁，请稍后再试");
      }
      if (limits.perClientDaily > 0 && (countClientDay.get(client, day) as { n: number }).n >= limits.perClientDaily) {
        return deny("client_daily", nextDay, "当前网络今天获取验证码的次数已达上限，请明天再试");
      }
      if (limits.clientPhonesDaily > 0 && !clientUsedPhone.get(client, day, hash)) {
        if ((clientPhonesDay.get(client, day) as { n: number }).n >= limits.clientPhonesDaily) {
          return deny("client_phones", nextDay, "当前网络今天验证的手机号太多了，请明天再试");
        }
      }
      if (limits.dailyBudget > 0 && (countGlobalDay.get(day) as { n: number }).n >= limits.dailyBudget) {
        return deny("budget", nextDay, "今天的验证码发送量已满，请明天再试");
      }

      insert.run("sms", now.toISOString(), day, hash, client);
      return { ok: true };
    },

    admitVerify(client, now) {
      if (limits.verifyPerClientHourly > 0) {
        const w = clientWindow.get("verify", client, new Date(now.getTime() - HOUR_MS).toISOString()) as { n: number; oldest: string | null };
        if (w.n >= limits.verifyPerClientHourly) return deny("verify_hourly", waitForWindow(w.oldest, now), "验证太频繁了，请稍后再试");
      }
      insert.run("verify", now.toISOString(), dayKey(now), "", client);
      return { ok: true };
    },

    purge(now) {
      return Number(purge.run(new Date(now.getTime() - KEEP_MS).toISOString()).changes);
    },
  };
}
