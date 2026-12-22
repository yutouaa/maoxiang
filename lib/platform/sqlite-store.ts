import type { DatabaseSync } from "node:sqlite";
import { dayKey, withDurableWrites } from "./sqlite";
import { sameHash, type FeatureEditCount, type ReadingStore, type StoredReading } from "./store";

/** ReadingStore 的 SQLite 实现。所有 JSON 列在读出时原样解析，契约校验在编排层做。 */

interface Row {
  id: string;
  species: string;
  status: "draft" | "ready";
  created_at: string;
  expires_at: string;
  input_json: string;
  chart_json: string;
  features_json: string | null;
  lore_json: string | null;
  reading_json: string | null;
  delete_token_hash: string;
  owner_id: string | null;
}

const parse = <T>(s: string | null): T | null => (s === null ? null : (JSON.parse(s) as T));

function toStored(r: Row): StoredReading {
  return {
    id: r.id,
    species: r.species,
    status: r.status,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    input: JSON.parse(r.input_json),
    chart: JSON.parse(r.chart_json),
    features: parse(r.features_json),
    lore: parse(r.lore_json),
    reading: parse(r.reading_json),
    deleteTokenHash: r.delete_token_hash,
    ownerId: r.owner_id,
  };
}

export function createSqliteStore(db: DatabaseSync): ReadingStore {
  const insert = db.prepare(
    `INSERT INTO readings (id, species, status, created_at, expires_at, input_json, chart_json, features_json, lore_json, reading_json, delete_token_hash, owner_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const get = db.prepare("SELECT * FROM readings WHERE id = ? AND species = ?");
  const setFeatures = db.prepare("UPDATE readings SET features_json = ?, lore_json = ? WHERE id = ?");
  const setLore = db.prepare("UPDATE readings SET lore_json = ? WHERE id = ?");
  const setChart = db.prepare("UPDATE readings SET chart_json = ? WHERE id = ?");
  const complete = db.prepare("UPDATE readings SET reading_json = ?, status = 'ready' WHERE id = ?");
  const countEdit = db.prepare(
    "INSERT INTO feature_edits (species, feature, from_value, to_value, count) VALUES (?, ?, ?, ?, 1) ON CONFLICT (species, feature, from_value, to_value) DO UPDATE SET count = count + 1",
  );
  const editCounts = db.prepare('SELECT feature, from_value AS "from", to_value AS "to", count FROM feature_edits WHERE species = ? ORDER BY count DESC, feature, from_value, to_value');
  const remove = db.prepare("DELETE FROM readings WHERE id = ? AND species = ?");
  const purge = db.prepare("DELETE FROM readings WHERE expires_at <= ?");
  const listOwned = db.prepare(
    "SELECT id, species, status, created_at, expires_at, input_json FROM readings WHERE owner_id = ? AND expires_at > ? ORDER BY created_at DESC, id LIMIT ?",
  );
  const claimRow = db.prepare("SELECT delete_token_hash, owner_id, expires_at FROM readings WHERE id = ? AND species = ?");
  const claimSet = db.prepare("UPDATE readings SET owner_id = ? WHERE id = ? AND species = ? AND owner_id IS NULL");
  const removeOwned = db.prepare("DELETE FROM readings WHERE id = ? AND species = ? AND owner_id = ?");
  const purgeCounters = db.prepare("DELETE FROM rate_counters WHERE day < ?");
  const purgeUsage = db.prepare("DELETE FROM usage_daily WHERE day < ?");

  return {
    insert(r) {
      insert.run(
        r.id,
        r.species,
        r.status,
        r.createdAt,
        r.expiresAt,
        JSON.stringify(r.input),
        JSON.stringify(r.chart),
        r.features ? JSON.stringify(r.features) : null,
        r.lore ? JSON.stringify(r.lore) : null,
        r.reading ? JSON.stringify(r.reading) : null,
        r.deleteTokenHash,
        r.ownerId ?? null,
      );
    },
    get(species, id, now) {
      const row = get.get(id, species) as unknown as Row | undefined;
      if (!row || new Date(row.expires_at).getTime() <= now.getTime()) return null;
      return toStored(row);
    },
    setFeatures(id, features, lore) {
      setFeatures.run(JSON.stringify(features), JSON.stringify(lore), id);
    },
    setLore(id, lore) {
      setLore.run(JSON.stringify(lore), id);
    },
    setChart(id, chart) {
      setChart.run(JSON.stringify(chart), id);
    },
    countFeatureEdits(species, edits) {
      for (const e of edits) countEdit.run(species, e.feature, e.from, e.to);
    },
    featureEditCounts(species) {
      // node:sqlite 的行是空原型对象，摊开成普通对象
      return editCounts.all(species).map((r) => ({ ...r }) as unknown as FeatureEditCount);
    },
    complete(id, reading) {
      complete.run(JSON.stringify(reading), id);
    },
    delete(species, id) {
      // 删除要落盘才算数：临时升到 FULL（平时是 NORMAL，见 openDatabase）
      return withDurableWrites(db, () => Number(remove.run(id, species).changes) > 0);
    },
    purgeExpired(now) {
      const n = withDurableWrites(db, () => Number(purge.run(now.toISOString()).changes));
      // 顺手清掉两天前的计数与 90 天前的用量
      const today = new Date(now.getTime());
      purgeCounters.run(dayKey(new Date(today.getTime() - 2 * 24 * 3600 * 1000)));
      purgeUsage.run(dayKey(new Date(today.getTime() - 90 * 24 * 3600 * 1000)));
      return n;
    },
    ping() {
      db.prepare("SELECT 1").get();
    },
    listByOwner(ownerId, now, limit) {
      const rows = listOwned.all(ownerId, now.toISOString(), limit) as unknown as Pick<Row, "id" | "species" | "status" | "created_at" | "expires_at" | "input_json">[];
      return rows.map((r) => ({
        id: r.id,
        species: r.species,
        status: r.status,
        name: (JSON.parse(r.input_json) as { name: string }).name,
        createdAt: r.created_at,
        expiresAt: r.expires_at,
      }));
    },
    claim(species, id, tokenHash, ownerId, now) {
      const row = claimRow.get(id, species) as unknown as Pick<Row, "delete_token_hash" | "owner_id" | "expires_at"> | undefined;
      if (!row || new Date(row.expires_at).getTime() <= now.getTime() || !sameHash(row.delete_token_hash, tokenHash)) return "gone";
      if (row.owner_id === ownerId) return "already";
      if (row.owner_id !== null) return "taken";
      // 条件里再带一次「还没有主人」：两个账号同时认领同一条，只有一个能成
      return Number(claimSet.run(ownerId, id, species).changes) === 1 ? "claimed" : "taken";
    },
    deleteOwned(species, id, ownerId) {
      return withDurableWrites(db, () => Number(removeOwned.run(id, species, ownerId).changes) > 0);
    },
    close() {
      if (db.isOpen) db.close();
    },
  };
}
