/**
 * 契约 v1 入口。所有线程只依赖这里，不依赖别的线程的实现。
 * 改契约走带 `contract` 标签的 PR，只由 T1 合并；文档见 docs/contracts.md。
 */
import { chartSchema } from "./chart";
import { featuresSchema } from "./features";
import { loreResultSchema } from "./lore";
import { petInputSchema } from "./pet";
import { readingSchema } from "./reading";
import { readingRecordSchema } from "./record";

export * from "./adapters";
export * from "./api";
export * from "./chart";
export * from "./common";
export * from "./errors";
export * from "./events";
export * from "./features";
export * from "./input-rules";
export * from "./lore";
export * from "./pet";
export * from "./reading";
export * from "./record";

/** 顶层 JSON 契约：每一个都必须带 schemaVersion 与 species（契约测试逐个检查）。 */
export const TOP_LEVEL_CONTRACTS = {
  PetInput: petInputSchema,
  ChartJSON: chartSchema,
  FeaturesJSON: featuresSchema,
  LoreResult: loreResultSchema,
  ReadingJSON: readingSchema,
  ReadingRecord: readingRecordSchema,
} as const;
