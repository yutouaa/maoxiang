/**
 * 点数账本的表（迁移 7）。
 *
 * - credit_entries：流水，只追加不改（触发器拦住 UPDATE）。余额就是最后一笔的 balance_after，库里另有约束保证它不为负；
 *   key 是幂等键（赠送按账号、充值按订单、退回按被退的那一笔，看到正文再断开的退回按账号加日期），同一个键只能记一次。
 * - credit_holds：扣了、但解读还没写完的那几笔，一份结果最多一条。写完删掉，没写成就退回再删掉；
 *   进程崩了留下的，由 releaseStale 退回。
 * - credit_signup_claims：领过新账号赠送的手机号，只存带密钥的哈希。它不随账号删除，否则注销再注册就能反复领。
 *
 * 注销账号（删 user 行）时流水与未完成的扣点随外键级联一并删除。
 */
export const CREDITS_SCHEMA_SQL = `
  CREATE TABLE credit_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('signup', 'purchase', 'reading', 'refund', 'adjust')),
    delta INTEGER NOT NULL CHECK (typeof(delta) = 'integer' AND delta <> 0),
    balance_after INTEGER NOT NULL CHECK (typeof(balance_after) = 'integer' AND balance_after >= 0),
    reading_id TEXT,
    key TEXT UNIQUE,
    at TEXT NOT NULL
  );
  CREATE INDEX credit_entries_user ON credit_entries (user_id, id);
  CREATE TRIGGER credit_entries_append_only BEFORE UPDATE ON credit_entries
  BEGIN
    SELECT RAISE(ABORT, 'credit_entries is append-only');
  END;
  CREATE TABLE credit_holds (
    reading_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
    entry_id INTEGER NOT NULL REFERENCES credit_entries (id) ON DELETE CASCADE,
    points INTEGER NOT NULL CHECK (points > 0),
    at TEXT NOT NULL
  );
  CREATE INDEX credit_holds_user ON credit_holds (user_id);
  CREATE TABLE credit_signup_claims (
    phone_hash TEXT PRIMARY KEY,
    at TEXT NOT NULL
  );
`;
