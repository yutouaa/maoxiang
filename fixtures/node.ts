import { readFileSync } from "node:fs";
import path from "node:path";
import { NdjsonEventParser, type StreamEvent } from "@/lib/contracts";
import type { FixtureSample } from "./index";

/** 读取某组样例的事件流（服务端与测试用；页面里用 fixtures/index.ts 的 JSON）。 */
export function readFixtureEvents(sample: Pick<FixtureSample, "dir">, variant: "normal" | "degraded" = "normal"): StreamEvent[] {
  const file = variant === "normal" ? "events.ndjson" : "events-degraded.ndjson";
  const text = readFileSync(path.join(process.cwd(), "fixtures", "cat", sample.dir, file), "utf8");
  const parser = new NdjsonEventParser();
  return [...parser.push(text), ...parser.flush()];
}

/** 原始 NDJSON 文本，供 mock 服务逐行回放。 */
export function readFixtureEventsText(sample: Pick<FixtureSample, "dir">, variant: "normal" | "degraded" = "normal"): string {
  const file = variant === "normal" ? "events.ndjson" : "events-degraded.ndjson";
  return readFileSync(path.join(process.cwd(), "fixtures", "cat", sample.dir, file), "utf8");
}
