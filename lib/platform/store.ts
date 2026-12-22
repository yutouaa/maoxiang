import { timingSafeEqual } from "node:crypto";
import type { ClaimOutcome, ReadingSummary } from "@/lib/auth/api-paths";
import type { FeatureEdit } from "./feature-edits";
import type { ChartJSON, FeaturesJSON, LoreResult, PublicInput, ReadingJSON } from "@/lib/contracts";

/**
 * 结果存储的接口。真实实现是 SQLite（lib/platform/sqlite-store.ts，T1-4）；内存实现用于单元测试。
 * 存的东西里没有生日（只有三柱盘面）、没有照片（只有识别出的特征）、没有删除令牌明文（只有哈希）。
 */
export interface StoredReading {
  id: string;
  species: string;
  status: "draft" | "ready";
  createdAt: string;
  expiresAt: string;
  input: PublicInput;
  chart: ChartJSON;
  features: FeaturesJSON | null;
  lore: LoreResult | null;
  reading: ReadingJSON | null;
  /** 删除令牌的 SHA-256 十六进制。 */
  deleteTokenHash: string;
  /** 归属的账号；匿名结果为 null（缺省也是 null）。 */
  ownerId?: string | null;
}

/** 两个十六进制摘要是否相等（定长比较）。 */
export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
}

export type FeatureEditCount = FeatureEdit & { count: number };

export interface ReadingStore {
  insert(record: StoredReading): void;
  /** 记录不存在、物种不符或已过期时返回 null。 */
  get(species: string, id: string, now: Date): StoredReading | null;
  setFeatures(id: string, features: FeaturesJSON, lore: LoreResult): void;
  setLore(id: string, lore: LoreResult): void;
  /** 生成解读前更新盘面里的流年流月（草稿跨了节气时）。 */
  setChart(id: string, chart: ChartJSON): void;
  /** 给「用户改正了识别结果」按特征取值累加匿名计数（见 feature-edits.ts）。 */
  countFeatureEdits(species: string, edits: readonly FeatureEdit[]): void;
  /** 读出上面的计数，次数多的在前。给维护脚本和测试用。 */
  featureEditCounts(species: string): FeatureEditCount[];
  /** 写入解读并把状态置为 ready。 */
  complete(id: string, reading: ReadingJSON): void;
  delete(species: string, id: string): boolean;
  /** 清掉已过期的记录，返回条数。 */
  purgeExpired(now: Date): number;
  /** 某个账号名下未过期的结果，新的在前，最多 limit 条。 */
  listByOwner(ownerId: string, now: Date, limit: number): ReadingSummary[];
  /**
   * 凭删除令牌的哈希把一条匿名结果归到账号下。找不到、已过期、物种不符、令牌不对都是 gone（不区分）；
   * 已经是自己的是 already；令牌对但归了别人是 taken。
   */
  claim(species: string, id: string, tokenHash: string, ownerId: string, now: Date): ClaimOutcome;
  /** 删除账号名下的一条结果；不是自己的或不存在返回 false。 */
  deleteOwned(species: string, id: string, ownerId: string): boolean;
  /** 健康检查用：确认存储还能读写，不可用时抛出。没有外部依赖的实现可以不提供。 */
  ping?(): void;
  close(): void;
}

export function createMemoryStore(): ReadingStore {
  const edits = new Map<string, number>();
  const rows = new Map<string, StoredReading>();
  const clone = <T>(v: T): T => structuredClone(v);
  return {
    insert(record) {
      rows.set(record.id, clone(record));
    },
    get(species, id, now) {
      const row = rows.get(id);
      if (!row || row.species !== species || new Date(row.expiresAt).getTime() <= now.getTime()) return null;
      return clone(row);
    },
    setFeatures(id, features, lore) {
      const row = rows.get(id);
      if (row) Object.assign(row, { features: clone(features), lore: clone(lore) });
    },
    setLore(id, lore) {
      const row = rows.get(id);
      if (row) row.lore = clone(lore);
    },
    setChart(id, chart) {
      const row = rows.get(id);
      if (row) row.chart = clone(chart);
    },
    countFeatureEdits(species, list) {
      for (const e of list) {
        const key = JSON.stringify([species, e.feature, e.from, e.to]);
        edits.set(key, (edits.get(key) ?? 0) + 1);
      }
    },
    featureEditCounts(species) {
      return [...edits]
        .map(([key, count]) => {
          const [sp, feature, from, to] = JSON.parse(key) as string[];
          return { sp, feature, from, to, count };
        })
        .filter((e) => e.sp === species)
        .map(({ feature, from, to, count }) => ({ feature, from, to, count }))
        .sort((a, b) => b.count - a.count);
    },
    complete(id, reading) {
      const row = rows.get(id);
      if (row) Object.assign(row, { reading: clone(reading), status: "ready" as const });
    },
    delete(species, id) {
      const row = rows.get(id);
      if (!row || row.species !== species) return false;
      return rows.delete(id);
    },
    listByOwner(ownerId, now, limit) {
      return [...rows.values()]
        .filter((r) => r.ownerId === ownerId && new Date(r.expiresAt).getTime() > now.getTime())
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit)
        .map((r) => ({ id: r.id, species: r.species, status: r.status, name: r.input.name, createdAt: r.createdAt, expiresAt: r.expiresAt }));
    },
    claim(species, id, tokenHash, ownerId, now) {
      const row = rows.get(id);
      if (!row || row.species !== species || new Date(row.expiresAt).getTime() <= now.getTime() || !sameHash(row.deleteTokenHash, tokenHash)) return "gone";
      if (row.ownerId === ownerId) return "already";
      if (row.ownerId) return "taken";
      row.ownerId = ownerId;
      return "claimed";
    },
    deleteOwned(species, id, ownerId) {
      const row = rows.get(id);
      if (!row || row.species !== species || row.ownerId !== ownerId) return false;
      return rows.delete(id);
    },
    purgeExpired(now) {
      let n = 0;
      for (const [id, row] of rows) {
        if (new Date(row.expiresAt).getTime() <= now.getTime()) {
          rows.delete(id);
          n++;
        }
      }
      return n;
    },
    close() {
      rows.clear();
    },
  };
}
