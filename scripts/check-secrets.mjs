// 密钥扫描（总则 13）：
// 1. 除 .env.example 外，任何 .env* 文件不得被 git 跟踪；
// 2. 被跟踪的文本文件里不得出现 `sk-` 开头的长串；
// 3. 本机若配了 LLM_API_KEY / VISION_API_KEY（环境变量或 .env.local），其值不得出现在任何被跟踪的文件里。
// 纯 Node 写法，Windows 与 Linux 通用。
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
  .split("\0")
  .filter(Boolean);

const problems = [];

for (const file of tracked) {
  const base = path.posix.basename(file);
  if (base.startsWith(".env") && base !== ".env.example") {
    problems.push(`${file}：.env 类文件不得被 git 跟踪`);
  }
}

const SK_PATTERN = /(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{20,}/;
const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|sqlite|db|pdf|zip)$/i;

// 本机已配置的密钥值（只在本机有，CI 里没有）
function localSecretValues() {
  const values = new Set();
  for (const name of ["LLM_API_KEY", "VISION_API_KEY"]) {
    if (process.env[name] && process.env[name].length >= 12) values.add(process.env[name]);
  }
  const envLocal = path.join(root, ".env.local");
  if (existsSync(envLocal)) {
    for (const line of readFileSync(envLocal, "utf8").split(/\r?\n/)) {
      const m = /^\s*(LLM_API_KEY|VISION_API_KEY)\s*=\s*(.+?)\s*$/.exec(line);
      if (m) {
        const v = m[2].replace(/^["']|["']$/g, "");
        if (v.length >= 12) values.add(v);
      }
    }
  }
  return [...values];
}
const secrets = localSecretValues();

for (const file of tracked) {
  if (BINARY_EXT.test(file) || file === "package-lock.json") continue;
  const full = path.join(root, file);
  if (!existsSync(full)) continue;
  const text = readFileSync(full, "utf8");
  if (SK_PATTERN.test(text)) problems.push(`${file}：出现 sk- 开头的长串，疑似密钥`);
  for (const s of secrets) {
    if (text.includes(s)) problems.push(`${file}：包含本机配置的密钥值（已脱敏，不回显）`);
  }
}

if (problems.length > 0) {
  console.error("密钥扫描失败：");
  for (const p of problems) console.error("  - " + p);
  process.exit(1);
}
console.log(`密钥扫描通过（${tracked.length} 个被跟踪文件）`);
