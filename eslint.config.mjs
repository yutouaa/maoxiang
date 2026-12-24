import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "next-env.d.ts",
    "public/pet-cutout/v1/ort*",
    // 从上游原样拷贝的开发 skill，不按本仓库的规则检查（docs/skills.md）
    ".claude/skills/**",
  ]),
]);

export default eslintConfig;
