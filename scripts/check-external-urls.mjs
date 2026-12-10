// 外域静态检测（总则 5）：app、components、public 里不得写外域地址（字体、CDN、统计脚本）。
// 这是第一道静态检查；运行时有 CSP（next.config.ts）和 e2e 的请求抓取兜底。
// 注释行忽略；确需保留的字符串在同一行加 `allow-external` 标记并写明理由。
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const roots = ["app", "components", "public"];
const EXT = /\.(ts|tsx|js|jsx|mjs|css|html|svg|json)$/;
const ALLOWED_HOSTS = new Set(["www.w3.org", "localhost", "127.0.0.1"]);
const URL_RE = /(?:https?:)?\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi;

function* walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) yield* walk(full);
    else if (EXT.test(name)) yield full;
  }
}

const problems = [];
for (const r of roots) {
  for (const file of walk(r)) {
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    lines.forEach((line, i) => {
      const t = line.trim();
      if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*") || line.includes("allow-external")) return;
      for (const m of line.matchAll(URL_RE)) {
        if (!ALLOWED_HOSTS.has(m[1].toLowerCase())) {
          problems.push(`${file.split(path.sep).join("/")}:${i + 1}：外域地址 ${m[1]}`);
        }
      }
    });
  }
}

if (problems.length > 0) {
  console.error("外域静态检测失败：");
  for (const p of problems) console.error("  - " + p);
  process.exit(1);
}
console.log("外域静态检测通过");
