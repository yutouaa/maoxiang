import { createHmac } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { AuthError } from "@/lib/auth/errors";
import type { Clock } from "@/lib/contracts";
import type { CreditGate } from "@/lib/platform/guards";
import { atomic, dayKey, withDurableWrites } from "@/lib/platform/sqlite";
import { CreditError } from "./errors";
import { READING_COST, SIGNUP_GRANT, type CreditEntry, type CreditKind } from "./rules";

/**
 * 点数账本。余额、扣、退都在同一个 SQLite 文件里，每个动作是一次同步的写事务，两个请求不会交错着都扣成功。
 *
 * 一次解读的点数怎么走：先扣（charge，记一笔流水、挂一条未完成），写完再结（settle）：
 * 拿到完整的 AI 解读就摘掉未完成，否则把那一笔退回。进程在中途崩了，未完成的那条还在库里，
 * 同一份结果重试时接着用它、不会再扣一次；没人重试就由 releaseStale 退回。
 *
 * 看到了 AI 写的正文再断开的（settleCut），每个账号每天只退一次。不退的那次算付过了：
 * 这份结果再生成时接着用那一笔，不另扣。
 */
export interface CreditLedger extends CreditGate {
  /** 当前余额。读之前会把该送的先送上、把崩溃留下的退回，所以读到的就是能用的。 */
  balance(userId: string): number;
  /** 有没有扣了还没结的：正在写解读，或刚断开、马上要退。这时余额可能很快又变，页面过一会儿再问。 */
  pending(userId: string): boolean;
  /** 最近的流水，新的在前。 */
  entries(userId: string, limit: number): CreditEntry[];
  /**
   * 到账：充值按订单号、人工调整按操作编号给 key，同一个 key 重复调用只记一次（applied 为 false）。
   * points 可以是负数（人工扣减），扣到负数会抛 CreditError。落盘后才返回。
   */
  grant(userId: string, g: { kind: "purchase" | "adjust"; points: number; key: string }): { balance: number; applied: boolean };
  /** 把放了太久还没写完的扣点退回（进程崩溃留下的），返回处理的条数。 */
  releaseStale(): number;
}

export interface CreditLedgerDeps {
  db: DatabaseSync;
  /** 手机号哈希的密钥（与会话密钥同一把）。 */
  secret: string;
  clock: Clock;
  log?: { info(event: string, fields?: Record<string, unknown>): void };
}

/** 扣了多久还没写完算崩溃留下的。整篇解读最长一分钟，这里留足余量。 */
export const STALE_HOLD_MS = 10 * 60 * 1000;

interface Hold {
  reading_id: string;
  user_id: string;
  entry_id: number;
  points: number;
}

export function createCreditLedger({ db, secret, clock, log }: CreditLedgerDeps): CreditLedger {
  const last = db.prepare("SELECT balance_after AS balance FROM credit_entries WHERE user_id = ? ORDER BY id DESC LIMIT 1");
  const insert = db.prepare("INSERT INTO credit_entries (user_id, kind, delta, balance_after, reading_id, key, at) VALUES (?, ?, ?, ?, ?, ?, ?)");
  const byKey = db.prepare("SELECT 1 FROM credit_entries WHERE key = ?");
  const userPhone = db.prepare('SELECT phoneNumber AS phone FROM "user" WHERE id = ?');
  const claimed = db.prepare("SELECT 1 FROM credit_signup_claims WHERE phone_hash = ?");
  const claim = db.prepare("INSERT OR IGNORE INTO credit_signup_claims (phone_hash, at) VALUES (?, ?)");
  const holdOf = db.prepare("SELECT reading_id, user_id, entry_id, points FROM credit_holds WHERE reading_id = ?");
  const lastFor = db.prepare("SELECT id, kind, delta FROM credit_entries WHERE user_id = ? AND reading_id = ? ORDER BY id DESC LIMIT 1");
  const anyHold = db.prepare("SELECT 1 FROM credit_holds WHERE user_id = ? LIMIT 1");
  const putHold = db.prepare("INSERT INTO credit_holds (reading_id, user_id, entry_id, points, at) VALUES (?, ?, ?, ?, ?)");
  const touchHold = db.prepare("UPDATE credit_holds SET at = ? WHERE reading_id = ?");
  const dropHold = db.prepare("DELETE FROM credit_holds WHERE reading_id = ?");
  const staleHolds = db.prepare(
    `SELECT h.reading_id AS id, json_extract(r.reading_json, '$.generatedBy') AS generatedBy
     FROM credit_holds h LEFT JOIN readings r ON r.id = h.reading_id WHERE h.at <= ?`,
  );
  const recent = db.prepare(
    `SELECT e.id, e.kind, e.delta, e.balance_after AS balanceAfter, e.at, json_extract(r.input_json, '$.name') AS petName
     FROM credit_entries e LEFT JOIN readings r ON r.id = e.reading_id WHERE e.user_id = ? ORDER BY e.id DESC LIMIT ?`,
  );

  const nowIso = () => clock.now().toISOString();
  const current = (userId: string): number => (last.get(userId) as { balance: number } | undefined)?.balance ?? 0;

  /** 记一笔流水，返回它的编号。余额会变负时抛 CreditError。只在 atomic 里调。 */
  const append = (userId: string, kind: CreditKind, delta: number, opts: { readingId?: string; key?: string } = {}): number => {
    const before = current(userId);
    if (before + delta < 0) throw new CreditError(before);
    return Number(insert.run(userId, kind, delta, before + delta, opts.readingId ?? null, opts.key ?? null, nowIso()).lastInsertRowid);
  };

  /** 摘掉未完成；没写成就退回那一笔。只在 atomic 里调。 */
  const close = (hold: Hold, delivered: boolean): void => {
    dropHold.run(hold.reading_id);
    if (!delivered) append(hold.user_id, "refund", hold.points, { readingId: hold.reading_id, key: `refund:${hold.entry_id}` });
  };

  /**
   * 这个账号为这份结果付过、还没退的那一笔：正在写的，或看到正文断开、当天已经退过一次的。没有就是 undefined。
   * 只在解读还没写好时问（写好的不会再走到扣点这一步），所以付过就是还欠着一份解读。
   */
  const paidFor = (userId: string, readingId: string): { id: number; points: number } | undefined => {
    const e = lastFor.get(userId, readingId) as { id: number; kind: CreditKind; delta: number } | undefined;
    return e?.kind === "reading" ? { id: e.id, points: -e.delta } : undefined;
  };

  /**
   * 新账号的赠送：不挂在注册那一步，而是每次要用余额之前补一次，已有的老账号也就一起有了。
   * 一个账号一次（流水的幂等键），一个手机号一次（领取记录不随注销删除）。
   */
  const ensureSignupGrant = (userId: string): void => {
    const key = `signup:${userId}`;
    if (byKey.get(key)) return;
    const user = userPhone.get(userId) as { phone: string | null } | undefined;
    if (!user) return;
    const hash = createHmac("sha256", secret).update(`credits:${user.phone ?? userId}`).digest("hex").slice(0, 32);
    if (claimed.get(hash)) return;
    atomic(db, () => {
      if (Number(claim.run(hash, nowIso()).changes) === 0) return;
      append(userId, "signup", SIGNUP_GRANT, { key });
    });
  };

  const releaseStale = (): number => {
    const cutoff = new Date(clock.now().getTime() - STALE_HOLD_MS).toISOString();
    const stale = staleHolds.all(cutoff) as { id: string; generatedBy: string | null }[];
    for (const s of stale) {
      // 解读其实已经存好了、只差结账那一步：算用掉，不退
      settle(s.id, s.generatedBy === "llm");
      log?.info("credits.stale_released", { id: s.id, delivered: s.generatedBy === "llm" });
    }
    return stale.length;
  };

  const balance = (userId: string): number => {
    releaseStale();
    ensureSignupGrant(userId);
    return current(userId);
  };

  const signedIn = (userId: string | null): string => {
    // 开着点数就一定要登录（见 runtime），走到这里还没有账号是接线出了错：宁可拦下，不白送
    if (!userId) throw new AuthError("unauthorized");
    return userId;
  };

  function settle(readingId: string, delivered: boolean): void {
    if (!holdOf.get(readingId)) return;
    atomic(db, () => {
      const hold = holdOf.get(readingId) as Hold | undefined;
      if (hold) close(hold, delivered);
    });
  }

  return {
    balance,

    requireEnough(maybeUser, readingId) {
      const userId = signedIn(maybeUser);
      const have = balance(userId);
      if (have >= READING_COST || (readingId && paidFor(userId, readingId))) return;
      throw new CreditError(have);
    },

    charge(maybeUser, readingId) {
      const userId = signedIn(maybeUser);
      balance(userId);
      atomic(db, () => {
        const hold = holdOf.get(readingId) as Hold | undefined;
        if (hold?.user_id === userId) {
          touchHold.run(nowIso(), readingId); // 上次扣了没写完：接着用，不再扣
          return;
        }
        if (hold) close(hold, false); // 别的账号留下的：先退给人家
        const paid = paidFor(userId, readingId);
        if (paid) {
          putHold.run(readingId, userId, paid.id, paid.points, nowIso()); // 上次看到一半断开、没退：这份已经付过，不另扣
          return;
        }
        const entryId = append(userId, "reading", -READING_COST, { readingId });
        putHold.run(readingId, userId, entryId, READING_COST, nowIso());
      });
    },

    settle,

    settleCut(readingId) {
      atomic(db, () => {
        const hold = holdOf.get(readingId) as Hold | undefined;
        if (!hold) return;
        dropHold.run(readingId);
        // 一天一次由幂等键保证：键里是账号和日期（上海日历日），当天第二次就记不进去了
        const key = `cut:${hold.user_id}:${dayKey(clock.now())}`;
        if (!byKey.get(key)) append(hold.user_id, "refund", hold.points, { readingId, key });
      });
    },

    pending: (userId) => anyHold.get(userId) !== undefined,

    entries(userId, limit) {
      // node:sqlite 的行是空原型对象，摊开成普通对象
      return recent.all(userId, limit).map((r) => ({ ...r }) as unknown as CreditEntry);
    },

    grant(userId, { kind, points, key }) {
      if (!Number.isSafeInteger(points) || points === 0) throw new RangeError("点数必须是非零整数");
      ensureSignupGrant(userId);
      return withDurableWrites(db, () =>
        atomic(db, () => {
          if (byKey.get(key)) return { balance: current(userId), applied: false };
          append(userId, kind, points, { key });
          return { balance: current(userId), applied: true };
        }),
      );
    },

    releaseStale,
  };
}
