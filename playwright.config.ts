import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);

// 开发容器里 Chromium 预装在固定路径，用 PLAYWRIGHT_CHROMIUM_EXECUTABLE 指过去；
// CI 与本机直接用 `npx playwright install chromium` 装的那份。
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined;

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
      use: { ...devices["Desktop Chrome"], launchOptions: { executablePath, args: ["--no-sandbox"] } },
    },
  ],
  webServer: {
    // 先 `npm run build`；e2e 跑的是生产构建，模型固定走 mock，不需要任何密钥
    command: `npx next start -p ${PORT} -H 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    // 内存库、关闭限流：每次启动都是干净的，E2E 不会被每日限额挡住
    env: { MODEL_MODE: "mock", DATABASE_PATH: ":memory:", RATE_DAILY_CREATE: "0", RATE_DAILY_PHOTO: "0", RATE_DAILY_READING: "0", DAILY_TOKEN_BUDGET: "0" },
    timeout: 120_000,
  },
});
