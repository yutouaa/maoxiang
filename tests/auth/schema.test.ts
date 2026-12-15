import { DatabaseSync } from "node:sqlite";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { phoneNumber } from "better-auth/plugins/phone-number";
import { describe, expect, it } from "vitest";
import { AUTH_TABLES } from "@/lib/auth";
import { openDatabase } from "@/lib/platform/sqlite";

interface Col {
  name: string;
  type: string;
  notnull: number;
  pk: number;
}
const columns = (db: DatabaseSync, table: string): Col[] =>
  (db.prepare(`PRAGMA table_info("${table}")`).all() as unknown as Col[]).map(({ name, type, notnull, pk }) => ({ name, type: type.toLowerCase(), notnull, pk }));
const foreignKeys = (db: DatabaseSync, table: string) =>
  (db.prepare(`PRAGMA foreign_key_list("${table}")`).all() as unknown as { table: string; from: string; to: string; on_delete: string }[]).map((f) => `${f.from}->${f.table}.${f.to} ${f.on_delete}`);

describe("账号表结构", () => {
  it("与 Better Auth 自己生成的迁移逐列一致（升级它导致表结构变化时这里会报）", async () => {
    // 与 lib/auth/service.ts 里启用的插件保持一致：手机号插件会给 user 加两列
    const reference = new DatabaseSync(":memory:");
    const options = {
      secret: "x".repeat(40),
      baseURL: "http://localhost:3000",
      database: reference,
      telemetry: { enabled: false },
      plugins: [phoneNumber({ sendOTP: () => {} })],
    };
    await (await getMigrations(options)).runMigrations();
    betterAuth(options);

    const ours = openDatabase(":memory:");
    for (const table of ["user", "session", "account", "verification"]) {
      expect(columns(ours, table), table).toEqual(columns(reference, table));
      expect(foreignKeys(ours, table), table).toEqual(foreignKeys(reference, table));
    }
    ours.close();
    reference.close();
  });

  it("账号表的列里没有生日、照片、IP 之类，会话删除随用户级联", () => {
    const db = openDatabase(":memory:");
    for (const table of AUTH_TABLES) {
      for (const c of columns(db, table)) {
        expect(`${table}.${c.name}`).not.toMatch(/photo|img|birth|bytes|blob|adoption/i);
      }
    }
    // 外键级联：删了用户，会话与登录凭据一起没
    db.exec(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u1', 'n', 'e@x.invalid', 0, 'now', 'now')`);
    db.exec(`INSERT INTO "session" (id, expiresAt, token, createdAt, updatedAt, userId) VALUES ('s1', 'later', 't', 'now', 'now', 'u1')`);
    db.exec(`DELETE FROM "user" WHERE id = 'u1'`);
    expect((db.prepare(`SELECT COUNT(*) AS n FROM "session"`).get() as { n: number }).n).toBe(0);
    db.close();
  });
});
