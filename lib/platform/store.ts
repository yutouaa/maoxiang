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
}

export interface ReadingStore {
  insert(record: StoredReading): void;
  /** 记录不存在、物种不符或已过期时返回 null。 */
  get(species: string, id: string, now: Date): StoredReading | null;
  setFeatures(id: string, features: FeaturesJSON, lore: LoreResult): void;
  setLore(id: string, lore: LoreResult): void;
  /** 生成解读前更新盘面里的流年流月（草稿跨了节气时）。 */
  setChart(id: string, chart: ChartJSON): void;
  /** 写入解读并把状态置为 ready。 */
  complete(id: string, reading: ReadingJSON): void;
  delete(species: string, id: string): boolean;
  /** 清掉已过期的记录，返回条数。 */
  purgeExpired(now: Date): number;
  /** 健康检查用：确认存储还能读写，不可用时抛出。没有外部依赖的实现可以不提供。 */
  ping?(): void;
  close(): void;
}

export function createMemoryStore(): ReadingStore {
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
    complete(id, reading) {
      const row = rows.get(id);
      if (row) Object.assign(row, { reading: clone(reading), status: "ready" as const });
    },
    delete(species, id) {
      const row = rows.get(id);
      if (!row || row.species !== species) return false;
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
