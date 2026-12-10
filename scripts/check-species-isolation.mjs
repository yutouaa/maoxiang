// 用法：node scripts/check-species-isolation.mjs [基准分支，默认取 GITHUB_BASE_REF 或 main]
// 只在有基准可比时有意义（PR）；找不到基准则跳过并说明。
import { execFileSync } from "node:child_process";
import { checkSpeciesIsolation } from "./lib/species-isolation.mjs";

const base = process.argv[2] ?? process.env.GITHUB_BASE_REF ?? "main";
let changed;
try {
  const ref = `origin/${base}`;
  changed = execFileSync("git", ["diff", "--name-only", `${ref}...HEAD`], { encoding: "utf8" })
    .split(/\r?\n/)
    .filter(Boolean);
} catch {
  console.log(`找不到基准 origin/${base}，跳过物种隔离检查`);
  process.exit(0);
}
const problems = checkSpeciesIsolation(changed);
if (problems.length > 0) {
  console.error("物种隔离检查失败：");
  for (const p of problems) console.error("  - " + p);
  process.exit(1);
}
console.log(`物种隔离检查通过（${changed.length} 个改动文件）`);
