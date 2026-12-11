import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.{ts,tsx}", "lib/**/*.test.{ts,tsx}", "scripts/**/*.test.{ts,mjs}"],
    exclude: ["node_modules", "e2e", ".next"],
    environment: "node",
    // 排盘必须与服务器时区无关：测试进程固定 TZ=UTC，另在测试里切换多个时区比对
    globalSetup: ["tests/setup/force-utc.ts"],
    // 狗桩（species/_fixture-dog）只在测试里可见
    env: { SPECIES_INCLUDE_FIXTURES: "1" },
    coverage: {
      provider: "v8",
      include: ["lib/**/*.ts"],
      exclude: ["lib/**/*.test.ts", "lib/**/index.ts"],
    },
  },
});
