import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { readFixtureEventsText } from "@/fixtures/node";
import type { ReadingRecord } from "@/lib/contracts";
import { catFixtures, featuresRejectedFixture } from "./fixtures";
import { mockApi, PNG_1X1 } from "./mock-api";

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

// 账号页的接口模拟：登录状态与「我的结果」都由页面向服务端问，这里替它答，画面不依赖真实的验证码与会话
const accountUser = { id: "u_walk", phoneMasked: "138****8000", createdAt: "2026-12-01T08:00:00.000Z" };
const accountReadings = [
  { id: "walkAaaaaaaaaaaaaaaa1", species: "cat", status: "ready", name: "阿墨", createdAt: "2026-12-08T03:00:00.000Z", expiresAt: "2027-06-06T03:00:00.000Z" },
  { id: "walkBbbbbbbbbbbbbbbb2", species: "cat", status: "draft", name: "名字特别长的一只小猫咪阿雪雪", createdAt: "2026-12-09T03:00:00.000Z", expiresAt: "2027-06-07T03:00:00.000Z" },
];
const creditEntries = [
  { id: 5, kind: "reading", delta: -10, balanceAfter: 5, at: "2026-12-10T04:00:00.000Z", petName: "阿墨" },
  { id: 4, kind: "refund", delta: 10, balanceAfter: 15, at: "2026-12-10T03:00:00.000Z", petName: "名字特别长的一只小猫咪阿雪雪" },
  { id: 3, kind: "reading", delta: -10, balanceAfter: 5, at: "2026-12-10T02:59:00.000Z", petName: "名字特别长的一只小猫咪阿雪雪" },
  { id: 1, kind: "signup", delta: 15, balanceAfter: 15, at: "2026-12-01T08:00:00.000Z", petName: null },
];
/** credits：余额；不传就是没开点数 */
async function mockAccount(page: Page, opts: { user: boolean; readings?: unknown[]; local?: boolean; credits?: number }) {
  await page.route("**/api/auth/session", (r) =>
    r.fulfill(json(200, { enabled: true, methods: ["phone"], user: opts.user ? accountUser : null, credits: opts.credits === undefined ? null : { balance: opts.user ? opts.credits : null, pending: false } })),
  );
  await page.route("**/api/account/credits", (r) => r.fulfill(json(200, { balance: opts.credits, pending: false, entries: creditEntries })));
  await page.route("**/api/auth/send-code", (r) => r.fulfill(json(200, { ok: true, resendAfterSec: 60, expiresInSec: 300 })));
  await page.route("**/api/account/readings", (r) => r.fulfill(json(200, { items: opts.readings ?? [] })));
  if (opts.local) {
    await page.addInitScript(() => {
      window.localStorage.setItem(
        "maoxiang.readings.v1",
        JSON.stringify([{ id: "walkLocalllllllllllll3", species: "cat", name: "本机的", deleteToken: "t".repeat(24), createdAt: "2026-12-10T01:00:00.000Z" }]),
      );
    });
  }
}

/** 合盘页的接口模拟：本机记着两只起过盘的，记录与出图都由这里答 */
async function mockHepan(page: Page) {
  const pets = [
    { id: "walkPetAaaaaaaaaaaaa1", name: "团子" },
    { id: "walkPetBbbbbbbbbbbbb2", name: "名字特别长的一只小猫咪" },
  ];
  await mockAccount(page, { user: false });
  await page.addInitScript((list) => {
    window.localStorage.setItem("maoxiang.readings.v1", JSON.stringify(list.map((p) => ({ ...p, species: "cat", deleteToken: "t".repeat(24), createdAt: "2026-12-10T01:00:00.000Z" }))));
  }, pets);
  for (const p of pets) {
    await page.route(`**/api/cat/readings/${p.id}`, (r) => r.fulfill(json(200, draft({ id: p.id, input: { ...exact.record.input, name: p.name } }))));
  }
  await page.route("**/api/cat/hepan/card", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG_1X1 }));
}

async function pickTwo(page: Page) {
  await page.getByRole("button", { name: "团子", exact: true }).click();
  await page.getByRole("button", { name: "名字特别长的一只小猫咪" }).click();
}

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
  {
    name: "账号页：未登录",
    path: "/account",
    setup: (page) => mockAccount(page, { user: false }),
    ready: 'form[aria-label="手机号登录"]',
  },
  {
    name: "账号页：验证码一步",
    path: "/account",
    setup: (page) => mockAccount(page, { user: false }),
    act: async (page) => {
      await page.getByLabel("手机号", { exact: true }).fill("13800138000");
      await page.getByRole("button", { name: "获取验证码" }).click();
    },
    ready: 'form[aria-label="输入验证码"]',
  },
  {
    name: "账号页：已登录，有结果与待收入的本机结果",
    path: "/account",
    setup: (page) => mockAccount(page, { user: true, readings: accountReadings, local: true }),
    ready: '[data-testid="my-readings"]',
  },
  {
    name: "账号页：已登录，还没有结果",
    path: "/account",
    setup: (page) => mockAccount(page, { user: true, readings: [] }),
    ready: 'nav[aria-label="开始"]',
  },
  {
    name: "账号页：注销确认框",
    path: "/account",
    setup: (page) => mockAccount(page, { user: true, readings: accountReadings }),
    act: async (page) => {
      await page.getByRole("button", { name: "注销账号" }).click();
    },
    ready: '[role="alertdialog"]',
  },
  {
    name: "账号页：点数明细展开",
    path: "/account",
    setup: (page) => mockAccount(page, { user: true, readings: accountReadings, credits: 5 }),
    act: async (page) => {
      await page.getByText("最近的明细").click();
    },
    ready: '[data-testid="credit-entries"]',
  },
  {
    name: "输入页：右上角的余额点开",
    path: "/cat",
    setup: (page) => mockAccount(page, { user: true, credits: 1280 }),
    act: async (page) => {
      await page.getByTestId("credit-balance-top").click();
    },
    ready: '[data-testid="credit-panel"]',
  },
  {
    name: "结果页：点了生成，点数不够",
    path: `/cat/r/${exact.id}`,
    setup: async (page) => {
      await mockApi(page, exact, { record: draft({ features: exact.features, lore: exact.lore }) });
      await mockAccount(page, { user: true, credits: 5 });
      await page.route("**/api/cat/readings/*/reading", (r) => r.fulfill(json(402, { error: { code: "insufficient_credits", message: "解读一次用 10 点，现在还有 5 点。" } })));
    },
    act: async (page) => {
      await page.getByTestId("credit-balance-top").waitFor();
      await page.getByRole("button", { name: "生成解读" }).filter({ visible: true }).first().click();
    },
    ready: "dialog[open]",
  },
  { name: "猫格测试：起始页", path: "/cat/quiz", ready: "main form" },
  {
    name: "猫格测试：结果与认定书",
    path: "/cat/quiz",
    act: async (page) => {
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "开始测" }).click();
      for (let i = 0; i < 12; i++) await page.getByTestId("quiz-option").first().click();
    },
    ready: '[data-testid="quiz-certificate"]',
  },
  {
    name: "合盘：挑两只",
    path: "/cat/hepan",
    setup: mockHepan,
    act: async (page) => {
      await page.getByRole("button", { name: "家里谁当家" }).click();
      await pickTwo(page);
    },
    ready: '[data-testid="hepan-pet"]',
  },
  {
    name: "合盘：结果与合盘图",
    path: "/cat/hepan",
    setup: mockHepan,
    act: async (page) => {
      await pickTwo(page);
      await page.getByRole("button", { name: "合一合" }).click();
    },
    ready: '[data-testid="hepan-card"]',
  },
  { name: "站点 404：路径不存在", path: "/nope/never", ready: "main h1", status: 404 },
  { name: "站点 404：物种未登记", path: "/dog", ready: "main h1", status: 404 },
];
