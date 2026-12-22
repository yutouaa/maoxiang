/**
 * 账号相关的表。结构与 Better Auth（user、session、account、verification，加手机号插件的两列）生成的一致，
 * 由 tests/auth/schema.test.ts 对照它自己的迁移输出逐列核对，升级它时表结构变了测试会报。
 * 我们自己手写迁移（而不是运行时让它建表），是为了和结果表共用同一套有版本号、可回滚的迁移流程。
 *
 * 隐私：手机号是登录必须的，明文存在 user.phoneNumber；session 里的 IP 与 UA 不记（见 service.ts 的钩子），
 * 库里没有生日、照片、IP 原文。注销账号时 user 行连同它的 session、account 一并删除（外键级联）。
 */
export const AUTH_TABLES = ["user", "session", "account", "verification", "app_secrets", "auth_events"] as const;

export const AUTH_SCHEMA_SQL = `
  CREATE TABLE "user" (
    "id" text NOT NULL PRIMARY KEY,
    "name" text NOT NULL,
    "email" text NOT NULL UNIQUE,
    "emailVerified" integer NOT NULL,
    "image" text,
    "createdAt" date NOT NULL,
    "updatedAt" date NOT NULL,
    "phoneNumber" text UNIQUE,
    "phoneNumberVerified" integer
  );
  CREATE TABLE "session" (
    "id" text NOT NULL PRIMARY KEY,
    "expiresAt" date NOT NULL,
    "token" text NOT NULL UNIQUE,
    "createdAt" date NOT NULL,
    "updatedAt" date NOT NULL,
    "ipAddress" text,
    "userAgent" text,
    "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE
  );
  CREATE TABLE "account" (
    "id" text NOT NULL PRIMARY KEY,
    "accountId" text NOT NULL,
    "providerId" text NOT NULL,
    "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
    "accessToken" text,
    "refreshToken" text,
    "idToken" text,
    "accessTokenExpiresAt" date,
    "refreshTokenExpiresAt" date,
    "scope" text,
    "password" text,
    "createdAt" date NOT NULL,
    "updatedAt" date NOT NULL
  );
  CREATE TABLE "verification" (
    "id" text NOT NULL PRIMARY KEY,
    "identifier" text NOT NULL,
    "value" text NOT NULL,
    "expiresAt" date NOT NULL,
    "createdAt" date NOT NULL,
    "updatedAt" date NOT NULL
  );
  CREATE INDEX "session_userId_idx" ON "session" ("userId");
  CREATE INDEX "account_userId_idx" ON "account" ("userId");
  CREATE INDEX "verification_identifier_idx" ON "verification" ("identifier");
  CREATE INDEX "verification_expiresAt_idx" ON "verification" ("expiresAt");
  -- 服务自己生成的会话签名密钥（没配 AUTH_SECRET 时用），只有一行
  CREATE TABLE app_secrets (
    name TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`;

/**
 * 防刷用的事件表（迁移 4）：每发一条验证码、每校验一次记一行，限流、冷却、全局预算都数这张表，落库所以重启不丢。
 * 号码只存带密钥的哈希（HMAC，密钥是会话密钥），库里没有号码明文；请求方是已哈希的地址摘要。保留两天，过期由 housekeep 清掉。
 */
export const AUTH_GUARD_SCHEMA_SQL = `
  CREATE TABLE auth_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('sms', 'verify')),
    at TEXT NOT NULL,
    day TEXT NOT NULL,
    phone_hash TEXT NOT NULL DEFAULT '',
    client TEXT NOT NULL
  );
  CREATE INDEX auth_events_phone ON auth_events (kind, phone_hash, at);
  CREATE INDEX auth_events_client ON auth_events (kind, client, at);
  CREATE INDEX auth_events_day ON auth_events (kind, day);
`;

/**
 * 结果归属（迁移 5）：readings 加 owner_id，指向 user。没有账号的匿名结果为 NULL，和以前一模一样。
 * 外键级联：注销账号（删 user 行）时，名下的结果一并删除，不留孤儿数据。
 */
export const OWNERSHIP_SCHEMA_SQL = `
  ALTER TABLE readings ADD COLUMN owner_id TEXT REFERENCES "user" ("id") ON DELETE CASCADE;
  CREATE INDEX readings_owner ON readings (owner_id, created_at);
`;
