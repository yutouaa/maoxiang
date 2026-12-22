import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { catFixtures } from "@/fixtures";
import { AUTH_TABLES } from "@/lib/auth";
import { MIGRATIONS, migrate, openDatabase, withDurableWrites } from "@/lib/platform/sqlite";
import { createSqliteStore } from "@/lib/platform/sqlite-store";
import { createMemoryStore, type ReadingStore, type StoredReading } from "@/lib/platform/store";

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(path.join(tmpdir(), "mx-store-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const NOW = new Date("2026-12-10T04:00:00Z");
const fx = catFixtures.exact;

function row(over: Partial<StoredReading> = {}): StoredReading {
  return {
    id: "recordIdForTests0001",
    species: "cat",
    status: "draft",
    createdAt: NOW.toISOString(),
    expiresAt: new Date(NOW.getTime() + 30 * 86400_000).toISOString(),
    input: { name: "雪团", sex: "female", mode: "exact" },
    chart: fx.chart,
    features: null,
    lore: null,
    reading: null,
    deleteTokenHash: "a".repeat(64),
    ownerId: null,
    ...over,
  };
}

const stores: [string, () => ReadingStore][] = [
  ["内存存储", () => createMemoryStore()],
  ["SQLite 存储", () => createSqliteStore(openDatabase(":memory:"))],
];

/** 归属测试要账号存在（SQLite 有外键），内存存储不检查。 */
const ownershipStores: [string, () => { store: ReadingStore; user(id: string): string }][] = [
  ["内存存储", () => ({ store: createMemoryStore(), user: (id) => id })],
  [
    "SQLite 存储",
    () => {
      const db = openDatabase(":memory:");
      return {
        store: createSqliteStore(db),
        user(id) {
          db.prepare(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, 'n', ?, 0, 'x', 'x')`).run(id, `${id}@x.invalid`);
          return id;
        },
      };
    },
  ],
];

describe.each(ownershipStores)("%s：结果归属", (_name, make) => {
  const HASH = "b".repeat(64);
  const ID = (n: number) => `ownedRecord${String(n).padStart(9, "0")}`;

  it("带归属插入、按账号列出：新的在前、过期的不列、别人的不列、有条数上限", () => {
    const { store, user } = make();
    const me = user("u-me");
    const other = user("u-other");
    store.insert(row({ id: ID(1), ownerId: me, createdAt: "2026-12-01T00:00:00.000Z" }));
    store.insert(row({ id: ID(2), ownerId: me, createdAt: "2026-12-05T00:00:00.000Z", input: { name: "球球", sex: "male", mode: "exact" }, status: "ready" }));
    store.insert(row({ id: ID(3), ownerId: me, expiresAt: new Date(NOW.getTime() - 1000).toISOString() }));
    store.insert(row({ id: ID(4), ownerId: other }));
    store.insert(row({ id: ID(5) })); // 匿名

    const list = store.listByOwner(me, NOW, 10);
    expect(list.map((r) => r.id)).toEqual([ID(2), ID(1)]);
    expect(list[0]).toEqual({ id: ID(2), species: "cat", status: "ready", name: "球球", createdAt: "2026-12-05T00:00:00.000Z", expiresAt: expect.any(String) });
    expect(store.listByOwner(me, NOW, 1).map((r) => r.id)).toEqual([ID(2)]);
    expect(store.listByOwner("nobody", NOW, 10)).toEqual([]);
    expect(store.get("cat", ID(1), NOW)?.ownerId).toBe(me);
    expect(store.get("cat", ID(5), NOW)?.ownerId).toBeNull();
  });

  it("认领：令牌对才行；重复认领是 already；别人已认领是 taken；找不到、过期、物种不符、令牌错都是 gone", () => {
    const { store, user } = make();
    const a = user("u-a");
    const b = user("u-b");
    store.insert(row({ id: ID(1), deleteTokenHash: HASH }));
    store.insert(row({ id: ID(2), deleteTokenHash: HASH, expiresAt: new Date(NOW.getTime() - 1000).toISOString() }));

    expect(store.claim("cat", ID(1), "c".repeat(64), a, NOW)).toBe("gone"); // 令牌错
    expect(store.claim("cat", ID(1), "short", a, NOW)).toBe("gone"); // 不是合法摘要
    expect(store.claim("cat", "nope", HASH, a, NOW)).toBe("gone");
    expect(store.claim("fixture-dog", ID(1), HASH, a, NOW)).toBe("gone");
    expect(store.claim("cat", ID(2), HASH, a, NOW)).toBe("gone"); // 过期
    expect(store.get("cat", ID(1), NOW)?.ownerId).toBeNull(); // 失败的认领没有留下痕迹

    expect(store.claim("cat", ID(1), HASH, a, NOW)).toBe("claimed");
    expect(store.claim("cat", ID(1), HASH, a, NOW)).toBe("already");
    expect(store.claim("cat", ID(1), HASH, b, NOW)).toBe("taken");
    expect(store.get("cat", ID(1), NOW)?.ownerId).toBe(a);
    expect(store.listByOwner(a, NOW, 10).map((r) => r.id)).toEqual([ID(1)]);
    expect(store.listByOwner(b, NOW, 10)).toEqual([]);
  });

  it("删除自己名下的：别人的、匿名的、不存在的都删不掉", () => {
    const { store, user } = make();
    const a = user("u-a");
    const b = user("u-b");
    store.insert(row({ id: ID(1), ownerId: a }));
    store.insert(row({ id: ID(2) }));
    expect(store.deleteOwned("cat", ID(1), b)).toBe(false);
    expect(store.deleteOwned("cat", ID(2), a)).toBe(false);
    expect(store.deleteOwned("cat", "nope", a)).toBe(false);
    expect(store.deleteOwned("fixture-dog", ID(1), a)).toBe(false);
    expect(store.deleteOwned("cat", ID(1), a)).toBe(true);
    expect(store.get("cat", ID(1), NOW)).toBeNull();
    expect(store.get("cat", ID(2), NOW)).not.toBeNull();
  });
});

describe("SQLite：账号注销级联", () => {
  it("删掉用户，名下的结果跟着没了，匿名的与别人的不受影响", () => {
    const db = openDatabase(":memory:");
    const s = createSqliteStore(db);
    for (const id of ["u-a", "u-b"]) db.prepare(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, 'n', ?, 0, 'x', 'x')`).run(id, `${id}@x.invalid`);
    s.insert(row({ id: "cascadeRecord0000001", ownerId: "u-a" }));
    s.insert(row({ id: "cascadeRecord0000002", ownerId: "u-b" }));
    s.insert(row({ id: "cascadeRecord0000003" }));
    db.prepare(`DELETE FROM "user" WHERE id = 'u-a'`).run();
    expect(s.get("cat", "cascadeRecord0000001", NOW)).toBeNull();
    expect(s.get("cat", "cascadeRecord0000002", NOW)).not.toBeNull();
    expect(s.get("cat", "cascadeRecord0000003", NOW)).not.toBeNull();
  });

  it("老库升级：迁移 5 之前存在的结果仍然可读，归属为空", () => {
    const db = new DatabaseSync(":memory:");
    migrate(db, MIGRATIONS.filter((m) => m.version <= 4));
    db.prepare(
      "INSERT INTO readings (id, species, status, created_at, expires_at, input_json, chart_json, delete_token_hash) VALUES (?, 'cat', 'draft', ?, ?, ?, ?, ?)",
    ).run("legacyRecord00000001", NOW.toISOString(), new Date(NOW.getTime() + 86400_000).toISOString(), JSON.stringify({ name: "老记录", sex: "female", mode: "exact" }), JSON.stringify(fx.chart), "a".repeat(64));
    // 5 以及之后的版本一次补齐
    expect(migrate(db, MIGRATIONS)).toEqual(MIGRATIONS.filter((m) => m.version > 4).map((m) => m.version));
    const s = createSqliteStore(db);
    expect(s.get("cat", "legacyRecord00000001", NOW)?.ownerId).toBeNull();
  });
});

describe.each(stores)("%s：同一份行为约定", (_name, make) => {
  it("插入后可读，内容原样；物种不符取不到", () => {
    const s = make();
    s.insert(row());
    expect(s.get("cat", "recordIdForTests0001", NOW)).toEqual(row());
    expect(s.get("fixture-dog", "recordIdForTests0001", NOW)).toBeNull();
    expect(s.get("cat", "nope", NOW)).toBeNull();
  });

  it("写特征与古籍、写古籍、完成解读（状态变 ready）", () => {
    const s = make();
    s.insert(row());
    s.setFeatures("recordIdForTests0001", fx.features, fx.lore);
    s.setLore("recordIdForTests0001", { ...fx.lore, hits: [] });
    let got = s.get("cat", "recordIdForTests0001", NOW);
    expect(got?.features).toEqual(fx.features);
    expect(got?.lore?.hits).toEqual([]);
    expect(got?.status).toBe("draft");
    s.complete("recordIdForTests0001", fx.reading);
    got = s.get("cat", "recordIdForTests0001", NOW);
    expect(got?.status).toBe("ready");
    expect(got?.reading).toEqual(fx.reading);
  });

  it("过期记录取不到，purgeExpired 清掉并返回条数", () => {
    const s = make();
    s.insert(row({ id: "expiredRecord0000001", expiresAt: new Date(NOW.getTime() - 1000).toISOString() }));
    s.insert(row({ id: "freshRecord000000001" }));
    expect(s.get("cat", "expiredRecord0000001", NOW)).toBeNull();
    expect(s.purgeExpired(NOW)).toBe(1);
    expect(s.get("cat", "freshRecord000000001", NOW)).not.toBeNull();
    expect(s.purgeExpired(NOW)).toBe(0);
  });

  it("删除：成功返回 true，再删或物种不符返回 false", () => {
    const s = make();
    s.insert(row());
    expect(s.delete("fixture-dog", "recordIdForTests0001")).toBe(false);
    expect(s.delete("cat", "recordIdForTests0001")).toBe(true);
    expect(s.delete("cat", "recordIdForTests0001")).toBe(false);
    expect(s.get("cat", "recordIdForTests0001", NOW)).toBeNull();
  });
});

describe("SQLite 细节", () => {
  it("数据落在文件里，重开后还在", () => {
    const file = path.join(tmp(), "nested", "m.db");
    const a = createSqliteStore(openDatabase(file));
    a.insert(row());
    a.complete("recordIdForTests0001", fx.reading);
    a.close();
    const b = createSqliteStore(openDatabase(file));
    const got = b.get("cat", "recordIdForTests0001", NOW);
    expect(got?.status).toBe("ready");
    expect(got?.reading).toEqual(fx.reading);
    b.close();
  });

  it("文件库用 WAL + synchronous=NORMAL；删除时临时升到 FULL，之后恢复；内存库不动", () => {
    const sync = (db: DatabaseSync) => (db.prepare("PRAGMA synchronous").get() as { synchronous: number }).synchronous;
    const NORMAL = 1;
    const FULL = 2;
    const file = path.join(tmp(), "sync.db");
    const db = openDatabase(file);
    expect((db.prepare("PRAGMA journal_mode").get() as { journal_mode: string }).journal_mode).toBe("wal");
    expect(sync(db)).toBe(NORMAL);

    const s = createSqliteStore(db);
    s.insert(row());
    expect(sync(db)).toBe(NORMAL); // 普通写入不升级

    // 删除执行时确实是 FULL：用 withDurableWrites 在里面读一次
    expect(withDurableWrites(db, () => sync(db))).toBe(FULL);
    expect(sync(db)).toBe(NORMAL);
    expect(s.delete("cat", "recordIdForTests0001")).toBe(true);
    expect(sync(db)).toBe(NORMAL); // 删除完恢复
    expect(s.get("cat", "recordIdForTests0001", NOW)).toBeNull();

    // fn 抛错也要恢复
    expect(() =>
      withDurableWrites(db, () => {
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(sync(db)).toBe(NORMAL);
    s.close();
  });

  it("迁移可重复执行：第二次不再应用，版本不变", () => {
    const db = new DatabaseSync(":memory:");
    expect(migrate(db)).toEqual(MIGRATIONS.map((m) => m.version));
    expect(migrate(db)).toEqual([]);
    const versions = (db.prepare("SELECT version FROM schema_migrations ORDER BY version").all() as { version: number }[]).map((r) => r.version);
    expect(versions).toEqual(MIGRATIONS.map((m) => m.version));
    db.close();
  });

  it("迁移失败会回滚并说明是哪一步", () => {
    const db = new DatabaseSync(":memory:");
    expect(() =>
      migrate(db, [
        { version: 1, description: "好的", sql: "CREATE TABLE a (x INTEGER)" },
        { version: 2, description: "坏的", sql: "CREATE TABLE b (x INTEGER); CREATE TABLE a (y INTEGER)" },
      ]),
    ).toThrow(/迁移 2（坏的）失败/);
    expect(() => db.prepare("SELECT 1 FROM b").get()).toThrow(); // 第二步整体回滚，b 不存在
    expect((db.prepare("SELECT version FROM schema_migrations").all() as unknown[]).length).toBe(1);
    db.close();
  });

  it("表结构里没有照片、生日、IP、图片相关的列", () => {
    const db = openDatabase(":memory:");
    // 账号表是 Better Auth 的结构（有 image、token、ipAddress 这些列名），它们的规则在 tests/auth/schema.test.ts 与 login.test.ts 里
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[])
      .map((r) => r.name)
      .filter((t) => !(AUTH_TABLES as readonly string[]).includes(t));
    const columns = tables.flatMap((t) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => `${t}.${c.name}`));
    expect(columns.length).toBeGreaterThan(10);
    for (const c of columns) expect(c).not.toMatch(/photo|image|img|birth|bytes|blob|\bip\b|address|token(?!s)(?!_hash)/i);
    // 删除令牌只有哈希列
    expect(columns).toContain("readings.delete_token_hash");
    db.close();
  });

  it("存下来的内容里没有生日明文与删除令牌明文", () => {
    const db = openDatabase(":memory:");
    const s = createSqliteStore(db);
    s.insert(row());
    const dump = JSON.stringify(db.prepare("SELECT * FROM readings").all());
    expect(dump).not.toMatch(/"birth"|2021-06-15/);
    db.close();
  });
});
