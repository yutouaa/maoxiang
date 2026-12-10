import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/setup/force-utc.ts"],
    coverage: {
      provider: "v8",
      include: ["lib/chart/**/*.ts"],
      reporter: ["text", "json-summary"],
    },
  },
});
