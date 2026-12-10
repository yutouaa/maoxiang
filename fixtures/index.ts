/**
 * fixtures 的类型化入口（可在页面、组件、测试里直接 import，不依赖 fs）。
 * 三组猫样例：exact（精确日期）、yearMonth（只知年月加到家日）、adoption（到家日）。
 * 每组含 input、chart、features、lore、reading、readingDegraded、record。
 * 事件流（NDJSON）是文本文件，服务端与测试用 fixtures/node.ts 读取。
 *
 * 样例由 scripts/build-fixtures.ts 生成；盘面是示例数据，T3 合并后以 computeChart 的输出为准。
 */
import type { ChartJSON, FeaturesJSON, LoreResult, PetInput, ReadingJSON, ReadingRecord } from "@/lib/contracts";

import adoptionChart from "./cat/adoption/chart.json";
import adoptionFeatures from "./cat/adoption/features.json";
import adoptionInput from "./cat/adoption/input.json";
import adoptionLore from "./cat/adoption/lore.json";
import adoptionReading from "./cat/adoption/reading.json";
import adoptionReadingDegraded from "./cat/adoption/reading-degraded.json";
import adoptionRecord from "./cat/adoption/record.json";
import exactChart from "./cat/exact/chart.json";
import exactFeatures from "./cat/exact/features.json";
import exactInput from "./cat/exact/input.json";
import exactLore from "./cat/exact/lore.json";
import exactReading from "./cat/exact/reading.json";
import exactReadingDegraded from "./cat/exact/reading-degraded.json";
import exactRecord from "./cat/exact/record.json";
import featuresEmpty from "./cat/features-empty.json";
import featuresRejected from "./cat/features-rejected.json";
import yearMonthChart from "./cat/year-month/chart.json";
import yearMonthFeatures from "./cat/year-month/features.json";
import yearMonthInput from "./cat/year-month/input.json";
import yearMonthLore from "./cat/year-month/lore.json";
import yearMonthReading from "./cat/year-month/reading.json";
import yearMonthReadingDegraded from "./cat/year-month/reading-degraded.json";
import yearMonthRecord from "./cat/year-month/record.json";

export interface FixtureSample {
  /** 样例所在目录名，也是 fixtures/node.ts 读取事件流时用的键。 */
  dir: "exact" | "year-month" | "adoption";
  id: string;
  input: PetInput;
  chart: ChartJSON;
  features: FeaturesJSON;
  lore: LoreResult;
  reading: ReadingJSON;
  readingDegraded: ReadingJSON;
  record: ReadingRecord;
}

export const catFixtures = {
  exact: {
    dir: "exact",
    id: "fixtureExact0000001",
    input: exactInput as PetInput,
    chart: exactChart as ChartJSON,
    features: exactFeatures as FeaturesJSON,
    lore: exactLore as LoreResult,
    reading: exactReading as ReadingJSON,
    readingDegraded: exactReadingDegraded as ReadingJSON,
    record: exactRecord as ReadingRecord,
  },
  yearMonth: {
    dir: "year-month",
    id: "fixtureYearMonth001",
    input: yearMonthInput as PetInput,
    chart: yearMonthChart as ChartJSON,
    features: yearMonthFeatures as FeaturesJSON,
    lore: yearMonthLore as LoreResult,
    reading: yearMonthReading as ReadingJSON,
    readingDegraded: yearMonthReadingDegraded as ReadingJSON,
    record: yearMonthRecord as ReadingRecord,
  },
  adoption: {
    dir: "adoption",
    id: "fixtureAdoption0001",
    input: adoptionInput as PetInput,
    chart: adoptionChart as ChartJSON,
    features: adoptionFeatures as FeaturesJSON,
    lore: adoptionLore as LoreResult,
    reading: adoptionReading as ReadingJSON,
    readingDegraded: adoptionReadingDegraded as ReadingJSON,
    record: adoptionRecord as ReadingRecord,
  },
} satisfies Record<string, FixtureSample>;

/** 照片被拒（质检不过）的识别结果，仍可手选。 */
export const featuresRejectedFixture = featuresRejected as FeaturesJSON;
/** 没有照片、尚未手选时的空状态。 */
export const featuresEmptyFixture = featuresEmpty as FeaturesJSON;

export const allCatFixtures: FixtureSample[] = [catFixtures.exact, catFixtures.yearMonth, catFixtures.adoption];
