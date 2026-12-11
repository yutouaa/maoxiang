import { readFileSync } from "node:fs";
import path from "node:path";
import type { FeaturesJSON } from "@/lib/contracts";
import type { FixtureSample } from "@/fixtures";

/**
 * 在 Playwright 里读样例。T1 的 fixtures/index.ts 用 `import x from "./a.json"`，
 * Playwright 的 ESM 加载器不认没有 `with { type: "json" }` 的 JSON 导入，所以这里改用 fs 读同一批文件。
 * 类型仍取自 @/fixtures（只导入类型，会被擦掉）。
 */
const root = path.join(process.cwd(), "fixtures", "cat");
const read = <T>(...parts: string[]): T => JSON.parse(readFileSync(path.join(root, ...parts), "utf8")) as T;

function load(dir: FixtureSample["dir"], id: string): FixtureSample {
  return {
    dir,
    id,
    input: read(dir, "input.json"),
    chart: read(dir, "chart.json"),
    features: read(dir, "features.json"),
    lore: read(dir, "lore.json"),
    reading: read(dir, "reading.json"),
    readingDegraded: read(dir, "reading-degraded.json"),
    record: read(dir, "record.json"),
  };
}

export const catFixtures = {
  exact: load("exact", "fixtureExact0000001"),
  yearMonth: load("year-month", "fixtureYearMonth001"),
  adoption: load("adoption", "fixtureAdoption0001"),
};

export const featuresRejectedFixture = read<FeaturesJSON>("features-rejected.json");
export const featuresEmptyFixture = read<FeaturesJSON>("features-empty.json");
