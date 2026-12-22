import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { readFixtureEventsText } from "@/fixtures/node";
import type { ReadingRecord } from "@/lib/contracts";
import { catFixtures, featuresRejectedFixture } from "./fixtures";
import { mockApi } from "./mock-api";

/**
 * 手机走查与可访问性扫描共用的「页面与状态」清单。
 * 每一项先准备好接口模拟，再给出要打开的路径与要等到的元素，所以手机用例与 axe 用例看到的是同一批画面。
 */
const exact = catFixtures.exact;

// 古籍条目页：取一条最长的可展示原文，窄屏最容易在它身上暴露溢出与换行问题
interface RawLore {
  id: string;
  quote: string;
  polarity: string;
  site_hidden?: boolean;
}
const loreDir = path.join(process.cwd(), "species", "cat", "lore");
const shownLore = readdirSync(loreDir)
  .filter((n) => /^03-条目-.+\.json$/.test(n))
  .flatMap((n) => JSON.parse(readFileSync(path.join(loreDir, n), "utf8")) as RawLore[])
  .filter((e) => !e.site_hidden && (e.polarity === "褒" || e.polarity === "中性"));
const longestLore = shownLore.reduce((a, b) => (b.quote.length > a.quote.length ? b : a));
const draft = (patch: Partial<ReadingRecord> = {}): ReadingRecord => ({ ...exact.record, status: "draft", features: null, lore: null, reading: null, ...patch });

export interface WalkPage {
  name: string;
  path: string;
  /** 打开前的接口模拟 */
  setup?: (page: Page) => Promise<void>;
  /** 打开后要等到的、能证明这个状态画好了的标记（CSS 选择器） */
  ready: string;
  /** 打开后还要做的操作，比如点「生成解读」 */
  act?: (page: Page) => Promise<void>;
  /** 期望的 HTTP 状态；缺省 200 */
  status?: number;
}

const json = (status: number, body: unknown) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

export const WALK_PAGES: WalkPage[] = [
  { name: "品牌首页", path: "/", ready: "main h1" },
  { name: "输入页", path: "/cat", ready: "main form" },
  { name: "关于本站", path: "/cat/about", ready: "main h1" },
  { name: "免责声明与隐私说明", path: "/cat/legal", ready: "main h1" },
  { name: "古籍条文总表", path: "/cat/lore", ready: "main h1" },
  { name: "古籍条目页（最长的一条原文）", path: `/cat/lore/${longestLore.id}`, ready: '[data-testid="lore-quote"]' },
  {
    name: "结果页：盘面就绪（没有照片）",
    path: `/cat/r/${exact.id}`,
    setup: async (page) => void (await mockApi(page, exact, { record: draft() })),
    ready: "#chart",
  },
  {
    name: "结果页：识别结果可改",
    path: `/cat/r/${exact.id}`,
    setup: async (page) => void (await mockApi(page, exact, { record: draft({ features: exact.features, lore: exact.lore }) })),
    ready: '[data-testid="feature-status"]',
  },
  {
    name: "结果页：照片被拒",
    path: `/cat/r/${exact.id}`,
    setup: async (page) => void (await mockApi(page, exact, { record: draft({ features: featuresRejectedFixture }) })),
    ready: '[data-testid="feature-status"]',
  },
  {
    name: "结果页：解读已完成，带分享位",
    path: `/cat/r/${exact.id}`,
    setup: async (page) => void (await mockApi(page, exact)),
    ready: '[data-testid="share-card-panel"]',
  },
  {
    name: "结果页：降级解读",
    path: `/cat/r/${exact.id}`,
    setup: async (page) =>
      void (await mockApi(page, exact, { record: draft({ features: exact.features }), readingBody: readFixtureEventsText(exact, "degraded") })),
    act: async (page) => {
      await page.getByRole("button", { name: "生成解读" }).click();
    },
    ready: '[data-testid="generated-by"]',
  },
  {
    name: "结果页：记录不存在",
    path: `/cat/r/${exact.id}`,
    setup: async (page) => void (await mockApi(page, exact, { record: "missing" })),
    ready: "main h1",
  },
  {
    name: "结果页：取记录失败",
    path: `/cat/r/${exact.id}`,
    setup: async (page) => {
      await page.route("**/api/cat/readings/**", (r) => r.fulfill(json(500, { error: { code: "internal", message: "服务暂时出了点问题。" } })));
    },
    ready: 'main [role="alert"]',
  },
  { name: "猫格测试：起始页", path: "/cat/quiz", ready: "main form" },
  {
    name: "猫格测试：结果与认定书",
    path: "/cat/quiz",
    act: async (page) => {
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "开始测" }).click();
      for (let i = 0; i < 12; i++) await page.getByTestId("quiz-question").locator("button.choice").first().click();
    },
    ready: '[data-testid="quiz-certificate"]',
  },
  { name: "站点 404：路径不存在", path: "/nope/never", ready: "main h1", status: 404 },
  { name: "站点 404：物种未登记", path: "/dog", ready: "main h1", status: 404 },
];
