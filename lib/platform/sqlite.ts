import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { AUTH_GUARD_SCHEMA_SQL, AUTH_SCHEMA_SQL, OWNERSHIP_SCHEMA_SQL } from "@/lib/auth/schema";
import { todayInShanghai } from "@/lib/contracts";
import { CREDITS_SCHEMA_SQL } from "@/lib/credits/schema";

/**
 * 落库用 Node 内置的 node:sqlite（无原生依赖，Windows 上不需要编译工具；Node 22.13 起无需开关）。
 *
 * 表里只有：结果记录（盘面、特征、古籍命中、解读、删除令牌哈希）、每日请求计数、每日模型用量，
 * 账号表（登录用的手机号、会话，见 lib/auth/schema.ts），以及点数账本（见 lib/credits/schema.ts）。
 * 没有生日、没有照片、没有 IP 原文——表结构由测试扫描，出现 photo、image、birth 之类的列名会失败（账号表有自己的一份规则）。
 */

export interface Migration {
  version: number;
  description: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    description: "结果记录",
    sql: `
      CREATE TABLE readings (
        id TEXT PRIMARY KEY,
        species TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft', 'ready')),
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        input_json TEXT NOT NULL,
        chart_json TEXT NOT NULL,
        features_json TEXT,
        lore_json TEXT,
        reading_json TEXT,
        delete_token_hash TEXT NOT NULL
      );
      CREATE INDEX readings_expires_at ON readings (expires_at);
    `,
  },
  {
    version: 2,
    description: "每日请求计数与模型用量",
    sql: `
      CREATE TABLE rate_counters (
        day TEXT NOT NULL,
        client TEXT NOT NULL,
        kind TEXT NOT NULL,
        count INTEGER NOT NULL,
        PRIMARY KEY (day, client, kind)
      );
      CREATE TABLE usage_daily (
        day TEXT PRIMARY KEY,
        tokens INTEGER NOT NULL,
        calls INTEGER NOT NULL
      );
    `,
  },
  {
    version: 3,
    description: "账号（手机号登录、会话）",
    sql: AUTH_SCHEMA_SQL,
  },
  {
    version: 4,
    description: "验证码防刷事件",
    sql: AUTH_GUARD_SCHEMA_SQL,
  },
  {
    version: 5,
    description: "结果归属账号",
    sql: OWNERSHIP_SCHEMA_SQL,
  },
  {
    version: 6,
    description: "识别结果改正的匿名计数",
    sql: `
      CREATE TABLE feature_edits (
        species TEXT NOT NULL,
        feature TEXT NOT NULL,
        from_value TEXT NOT NULL,
        to_value TEXT NOT NULL,
        count INTEGER NOT NULL,
        PRIMARY KEY (species, feature, from_value, to_value)
      );
    `,
  },
  {
    version: 7,
    description: "点数账本",
    sql: CREDITS_SCHEMA_SQL,
  },
];

/** 打开数据库并应用迁移。迁移可重复执行：已应用的版本跳过。 */
export function openDatabase(file: string, migrations: Migration[] = MIGRATIONS): DatabaseSync {
  if (file !== ":memory:") mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  // 删除时把页内容抹零：用户删除结果后不在文件里留残片
  db.exec("PRAGMA secure_delete = ON; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
  // WAL 下 NORMAL 提交不逐次 fsync（写入快得多）：进程崩溃不丢数据，整机断电最多丢最近几次提交。
  // 结果记录丢几条无碍（用户可以重新生成），计数也只是限流依据；删除要落实，由 withDurableWrites 在删除时临时升到 FULL。
  if (file !== ":memory:") db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
  migrate(db, migrations);
  return db;
}

/**
 * 在 fn 执行期间把 synchronous 升到 FULL，让这一次提交落盘后才返回；结束后恢复 NORMAL。
 * 只能在事务之外用（SQLite 不允许事务里改这个设置）。用于删除：用户点了删除，就不能因为断电又出现。
 */
export function withDurableWrites<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("PRAGMA synchronous = FULL;");
  try {
    return fn();
  } finally {
    db.exec("PRAGMA synchronous = NORMAL;");
  }
}

/**
 * 把 fn 里的读写放进一个写事务：要么都成，要么都不成。fn 必须是同步的。
 * 一开始就拿写锁（IMMEDIATE），另一个进程（如 scripts/ 里的维护脚本）同时在写时按 busy_timeout 排队，不会读完再写才发现冲突。
 * Better Auth 在同一条连接上有跨 await 的事务，正好撞上时不能再开一层，改用保存点嵌在它里面。
 */
export function atomic<T>(db: DatabaseSync, fn: () => T): T {
  let commit = "COMMIT";
  let rollback = "ROLLBACK";
  try {
    db.exec("BEGIN IMMEDIATE");
  } catch (e) {
    if (!(e instanceof Error && e.message.includes("within a transaction"))) throw e;
    db.exec("SAVEPOINT atomic");
    commit = "RELEASE atomic";
    rollback = "ROLLBACK TO atomic; RELEASE atomic";
  }
  try {
    const result = fn();
    db.exec(commit);
    return result;
  } catch (e) {
    db.exec(rollback);
    throw e;
  }
}

export function migrate(db: DatabaseSync, migrations: Migration[] = MIGRATIONS): number[] {
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  const done = new Set((db.prepare("SELECT version FROM schema_migrations").all() as { version: number }[]).map((r) => r.version));
  const applied: number[] = [];
  for (const m of [...migrations].sort((a, b) => a.version - b.version)) {
    if (done.has(m.version)) continue;
    db.exec("BEGIN");
    try {
      db.exec(m.sql);
      db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(m.version, new Date().toISOString());
      db.exec("COMMIT");
      applied.push(m.version);
    } catch (e) {
      db.exec("ROLLBACK");
      throw new Error(`数据库迁移 ${m.version}（${m.description}）失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return applied;
}

/** Asia/Shanghai 的日历日，格式 YYYY-MM-DD；限流与预算都按它分日。 */
export function dayKey(now: Date): string {
  const d = todayInShanghai(now);
  return `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
}

/** 距离下一个上海零点还有多少秒（限流的 Retry-After 用）。 */
export function secondsUntilNextDay(now: Date): number {
  const shifted = now.getTime() + 8 * 3600 * 1000;
  const dayMs = 24 * 3600 * 1000;
  return Math.max(1, Math.ceil((dayMs - (shifted % dayMs)) / 1000));
}
