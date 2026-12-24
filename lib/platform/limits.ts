import type { DatabaseSync } from "node:sqlite";
import type { Clock } from "@/lib/contracts";
import type { PlatformConfig } from "./config";
import type { AdmitKind, Admission, RequestGuard } from "./guards";
import { dayKey, secondsUntilNextDay } from "./sqlite";

/**
 * 请求准入：
 * - 每个请求方（已哈希的 IP 摘要）每天（Asia/Shanghai 日历日）各类请求有上限，计数落在 SQLite，重启不丢；
 * - 照片与解读有全局并发上限（内存计数，只在本进程内有意义，单进程部署够用）；
 * 上限为 0 表示不限。被拒时给出建议等待秒数：日限等到次日零点，并发限等几秒。
 */
export interface LimitsConfig {
  dailyLimits: PlatformConfig["dailyLimits"];
  concurrency: PlatformConfig["concurrency"];
}

const CONCURRENT_RETRY_SEC = 5;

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
      if (dailyMax > 0) {
        const used = (read.get(day, ctx.client, kind) as { count: number } | undefined)?.count ?? 0;
        if (used >= dailyMax) return { ok: false, retryAfterSec: secondsUntilNextDay(now) };
      }
      if (kind === "create" || kind === "edit") {
        if (dailyMax > 0) bump.run(day, ctx.client, kind);
        return { ok: true, release() {} };
      }

      const concurrentMax = limits.concurrency[kind];
      if (concurrentMax > 0 && active[kind] >= concurrentMax) return { ok: false, retryAfterSec: CONCURRENT_RETRY_SEC };
      if (dailyMax > 0) bump.run(day, ctx.client, kind);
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
