import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
// 第二台服务器开着「起盘要先登录」（缺省行为），只给 login-gate.spec 用；其余用例在第一台上免登录跑主流程
const GATE_PORT = PORT + 1;

// 两台服务器都跑生产构建，模型固定走 mock，不需要任何密钥；内存库、关闭限流，每次启动都是干净的
const serverEnv = {
  MODEL_MODE: "mock",
  DATABASE_PATH: ":memory:",
  RATE_DAILY_CREATE: "0",
  RATE_DAILY_PHOTO: "0",
  RATE_DAILY_READING: "0",
  RATE_DAILY_EDIT: "0",
  DAILY_TOKEN_BUDGET: "0",
  // 假短信不回显验证码，改写到文件，e2e 从那里取（e2e/support/sms-outbox.ts）
  SMS_FAKE_ECHO: "0",
  SMS_FAKE_OUTBOX: path.join(process.cwd(), ".data", "e2e-sms-outbox.jsonl"),
  // 所有 e2e 请求在服务端看来是同一个来源，来源级的防刷闸关掉；冷却与号码日限保留（每个用例用自己的号码）
  SMS_PER_CLIENT_HOURLY: "0",
  SMS_PER_CLIENT_DAILY: "0",
  SMS_CLIENT_PHONES_DAILY: "0",
  SMS_DAILY_BUDGET: "0",
  AUTH_VERIFY_PER_CLIENT_HOURLY: "0",
};
const server = (port: number, env: Record<string, string>) => ({
  // 先 `npm run build`
  command: `npx next start -p ${port} -H 127.0.0.1`,
  url: `http://127.0.0.1:${port}`,
  reuseExistingServer: !process.env.CI,
  env: { ...serverEnv, ...env },
  timeout: 120_000,
});

// 开发容器里 Chromium 预装在固定路径，用 PLAYWRIGHT_CHROMIUM_EXECUTABLE 指过去；
// CI 与本机直接用 `npx playwright install chromium` 装的那份。
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined;

// WebKit（含 iPhone 机型）要另装浏览器：`npx playwright install webkit`，之后用 E2E_WEBKIT=1 打开。
// 默认不含 WebKit 项目，避免没装就报错；CI 里由单独的 e2e-webkit 作业（Linux）安装并打开。
const withWebkit = process.env.E2E_WEBKIT === "1";
const chromiumLaunch = { executablePath, args: ["--no-sandbox"] };
const mobileSpecs = /(mobile|a11y)\.spec\.ts/;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "off",
  },
  projects: [
    {
      name: "chromium",
      testIgnore: /(mobile|tablet|wechat|network)\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], launchOptions: chromiumLaunch },
    },
    // 手机走查（T2-5）：小屏与大屏 Android 机型，Chromium 引擎
    { name: "phone-small", testMatch: mobileSpecs, use: { ...devices["Galaxy S5"], launchOptions: chromiumLaunch } },
    { name: "phone-large", testMatch: [mobileSpecs, /network\.spec\.ts/], use: { ...devices["Pixel 7"], launchOptions: chromiumLaunch } },
    // 平板竖放（iPad Air 的宽度）：同一份走查，加上平板自己的版式
    { name: "tablet", testMatch: /(mobile|tablet)\.spec\.ts/, use: { ...devices["Galaxy Tab S4"], viewport: { width: 820, height: 1180 }, launchOptions: chromiumLaunch } },
    // 微信内置浏览器：同一台机型，UA 里带 MicroMessenger
    {
      name: "phone-wechat",
      testMatch: /wechat\.spec\.ts/,
      use: {
        ...devices["Pixel 7"],
        userAgent: `${devices["Pixel 7"].userAgent} MicroMessenger/8.0.49.2600(0x28003133) NetType/WIFI Language/zh_CN`,
        launchOptions: chromiumLaunch,
      },
    },
    ...(withWebkit
      ? [
          // iPhone SE（320 宽，最小的屏）与 iPhone 14 Pro Max，WebKit 引擎
          { name: "webkit-phone-small", testMatch: [mobileSpecs, /login-gate\.spec\.ts/, /pet-cutout\.spec\.ts/, /page-turn\.spec\.ts/], use: { ...devices["iPhone SE"] } },
          { name: "webkit-phone-large", testMatch: mobileSpecs, use: { ...devices["iPhone 14 Pro Max"] } },
        ]
      : []),
  ],
  webServer: [server(PORT, { AUTH_REQUIRE_LOGIN: "0" }), server(GATE_PORT, { QUIZ_REQUIRE_LOGIN: "1" })],
});
