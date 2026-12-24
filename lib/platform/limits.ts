import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Clock } from "@/lib/contracts";
import type { PlatformConfig } from "./config";
import type { AdmitKind, Admission, RequestGuard } from "./guards";
import { dayKey, secondsUntilNextDay } from "./sqlite";

/**
 * 请求准入：
 * - 各类请求每天（Asia/Shanghai 日历日）有上限，计数落在 SQLite，重启不丢。登录了的按账号算；
 *   来源（已哈希的 IP 摘要）那一道同时在，但放宽到 SOURCE_FACTOR 倍：同一个出口后面可能有很多人，
 *   只有换着账号来的才碰得到它。没登录的只有来源可认，按原数算；
 * - 照片与解读有全局并发上限（内存计数，只在本进程内有意义，单进程部署够用）；
 * 上限为 0 表示不限。被拒时给出建议等待秒数：日限等到次日零点，并发限等几秒。
 */
export interface LimitsConfig {
  dailyLimits: PlatformConfig["dailyLimits"];
  concurrency: PlatformConfig["concurrency"];
}

const CONCURRENT_RETRY_SEC = 5;
/** 登录了的请求，来源那一道的上限是账号上限的几倍。 */
export const SOURCE_FACTOR = 5;

/** 计数表里账号的写法：存摘要，不存账号编号，注销后这张表里（留两天）也认不出是谁。 */
const accountKey = (id: string): string => `u:${createHash("sha256").update(`rate:${id}`).digest("hex").slice(0, 16)}`;

export function createRequestGuard(db: DatabaseSync, clock: Clock, limits: LimitsConfig): RequestGuard {
  const read = db.prepare("SELECT count FROM rate_counters WHERE day = ? AND client = ? AND kind = ?");
  const bump = db.prepare(
    `INSERT INTO rate_counters (day, client, kind, count) VALUES (?, ?, ?, 1)
     ON CONFLICT (day, client, kind) DO UPDATE SET count = count + 1`,
  );
  const active: Record<"photo" | "reading", number> = { photo: 0, reading: 0 };

  return {
    admit(kind: AdmitKind, ctx): Admission {
      const now = clock.now();
      // 先只查、不计数：两道闸都过了才记一次。任何一道拒绝都不会占掉另一道的额度
      // （被并发限拒绝的请求不烧日配额，被日限拒绝的请求不占并发名额）。
      const dailyMax = limits.dailyLimits[kind];
      const day = dayKey(now);
      const counters = ctx.account
        ? [{ key: accountKey(ctx.account), max: dailyMax }, { key: ctx.client, max: dailyMax * SOURCE_FACTOR }]
        : [{ key: ctx.client, max: dailyMax }];
      const count = () => {
        if (dailyMax > 0) for (const c of counters) bump.run(day, c.key, kind);
      };
      if (dailyMax > 0) {
        for (const c of counters) {
          const used = (read.get(day, c.key, kind) as { count: number } | undefined)?.count ?? 0;
          if (used >= c.max) return { ok: false, retryAfterSec: secondsUntilNextDay(now) };
        }
      }
      if (kind === "create" || kind === "edit") {
        count();
        return { ok: true, release() {} };
      }

      const concurrentMax = limits.concurrency[kind];
      if (concurrentMax > 0 && active[kind] >= concurrentMax) return { ok: false, retryAfterSec: CONCURRENT_RETRY_SEC };
      count();
      active[kind]++;
      let released = false;
      return {
        ok: true,
        release() {
          if (released) return;
          released = true;
          active[kind]--;
        },
      };
    },
  };
}
