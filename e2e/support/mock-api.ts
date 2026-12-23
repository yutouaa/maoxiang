import type { Page, Route } from "@playwright/test";
import type { FeaturesJSON, LoreResult, ReadingRecord } from "@/lib/contracts";
import type { FixtureSample } from "@/fixtures";
import { readFixtureEventsText } from "@/fixtures/node";

/**
 * 用 fixtures 假扮编排接口（契约第 2 节的 6 个接口），让页面在没有后端时也能走完整流程。
 * 只拦 /api/cat/readings 下的请求；记下每个请求，供用例断言（方法、路径、请求头、体）。
 */
export interface MockOptions {
  /** GET 记录的响应；"missing" 表示 404 */
  record?: ReadingRecord | "missing";
  /** 上传照片后返回的识别结果 */
  photoResult?: FeaturesJSON;
  /** PUT 特征后返回的 { features, lore }；缺省回显提交的清单 */
  putResult?: (selections: Array<{ feature: string; value: string }>) => { features: FeaturesJSON; lore: LoreResult };
  /** 解读事件流（NDJSON 文本）；缺省是 sample 的正常流 */
  readingBody?: string;
  readingStatus?: number;
  /** 解读响应延后多少毫秒才给（用来观察「推演中」） */
  readingDelayMs?: number;
  /** 创建草稿的响应 */
  created?: { id: string; deleteToken: string };
  deleteStatus?: number;
  /** 按点开分享链接的访客打开结果页。缺省是主人：本机记着这份结果的删除凭证 */
  visitor?: boolean;
}

export interface Seen {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string | null;
  contentType: string;
}

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

// 1×1 的透明 PNG：分享卡接口在这里只需要给得出一张能解码的图
export const PNG_1X1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

export async function mockApi(page: Page, sample: FixtureSample, opts: MockOptions = {}): Promise<Seen[]> {
  const seen: Seen[] = [];
  await page.route("**/api/cat/card/**", (route) => route.fulfill({ status: 200, contentType: "image/png", body: PNG_1X1 }));
  const base = sample.record;
  const record = opts.record ?? base;
  if (!opts.visitor) {
    // 只在打开这份结果的结果页时补记一条，别的页面（起盘后看本机记录的用例）不受影响
    await page.addInitScript(
      ([id]) => {
        if (!location.pathname.endsWith(`/r/${id}`) || localStorage.getItem("maoxiang.readings.v1")) return;
        localStorage.setItem("maoxiang.readings.v1", JSON.stringify([{ id, species: "cat", name: "雪团", deleteToken: "owner-token-0123456789", createdAt: "2026-12-10T00:00:00Z" }]));
      },
      [sample.id],
    );
  }
  await page.route("**/api/cat/readings**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    seen.push({
      method: req.method(),
      path,
      headers: req.headers(),
      body: req.postData(),
      contentType: req.headers()["content-type"] ?? "",
    });
    const tail = path.replace(/^\/api\/cat\/readings\/?/, "");

    if (tail === "" && req.method() === "POST") {
      const c = opts.created ?? { id: sample.id, deleteToken: "delete-token-0123456789abcdef" };
      return json(route, 200, { id: c.id, deleteToken: c.deleteToken, expiresAt: "2027-06-01T00:00:00+08:00", chart: base.chart });
    }
    const [id, action] = tail.split("/");
    if (!action && req.method() === "GET") {
      if (record === "missing") return json(route, 404, { error: { code: "not_found", message: "这份结果不存在，或已过期。" } });
      return json(route, 200, record);
    }
    if (!action && req.method() === "DELETE") {
      const status = opts.deleteStatus ?? 204;
      if (status === 204) return route.fulfill({ status: 204 });
      return json(route, status, { error: { code: "forbidden", message: "删除凭证不对。" } });
    }
    if (action === "photo" && req.method() === "POST") {
      return json(route, 200, opts.photoResult ?? sample.features);
    }
    if (action === "features" && req.method() === "PUT") {
      const sent = (JSON.parse(req.postData() ?? "{}") as { features: Array<{ feature: string; value: string }> }).features;
      if (opts.putResult) return json(route, 200, opts.putResult(sent));
      return json(route, 200, {
        features: { ...sample.features, status: "ok", features: sent.map((s) => ({ ...s, confidence: 1, source: "user" })) },
        lore: sample.lore,
      });
    }
    if (action === "reading" && req.method() === "POST") {
      if (opts.readingDelayMs) await new Promise((r) => setTimeout(r, opts.readingDelayMs));
      return route.fulfill({
        status: opts.readingStatus ?? 200,
        contentType: opts.readingStatus && opts.readingStatus >= 400 ? "application/json" : "application/x-ndjson",
        body: opts.readingBody ?? readFixtureEventsText(sample),
      });
    }
    void id;
    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: { code: "not_found", message: "未模拟的接口" } }) });
  });
  return seen;
}
