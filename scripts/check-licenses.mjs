// 依赖许可扫描（总则 6）：不得出现 AGPL、GPL 许可的依赖（LGPL 允许，仅限动态链接的二进制，如 sharp 的 libvips）。
// 双许可表达式（A OR B）只要有一个选项不含 GPL 就算通过。
import * as checker from "license-checker-rseidelsohn";

const root = process.cwd();

const result = await new Promise((resolve, reject) => {
  checker.init({ start: root, production: false, excludePrivatePackages: true }, (err, json) =>
    err ? reject(err) : resolve(json),
  );
});

function isGpl(license) {
  // 「GPL」前一个字符是 L 的是 LGPL，放行；其余（GPL、AGPL）视为不可用
  return /(?<!L)GPL/i.test(license);
}

function acceptable(licenseField) {
  const text = Array.isArray(licenseField) ? licenseField.join(" OR ") : String(licenseField ?? "");
  if (!text || /UNKNOWN/i.test(text)) return { ok: false, reason: "许可未知" };
  const alternatives = text.replace(/[()*]/g, "").split(/\s+OR\s+/i);
  return alternatives.some((a) => !isGpl(a)) ? { ok: true } : { ok: false, reason: "GPL 类许可" };
}

const bad = [];
const counts = new Map();
for (const [pkg, info] of Object.entries(result)) {
  const lic = Array.isArray(info.licenses) ? info.licenses.join(" OR ") : String(info.licenses);
  counts.set(lic, (counts.get(lic) ?? 0) + 1);
  const verdict = acceptable(info.licenses);
  if (!verdict.ok) bad.push(`${pkg}（${lic}）：${verdict.reason}`);
}

console.log(`许可扫描：${Object.keys(result).length} 个包`);
for (const [lic, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)}  ${lic}`);
if (bad.length > 0) {
  console.error("\n以下依赖不符合许可要求：");
  for (const b of bad) console.error("  - " + b);
  process.exit(1);
}
console.log("许可扫描通过");
