// 打印古籍加载统计报告：npx tsx scripts/lore-report.ts [物种目录名，默认 cat]
// 只输出条数与过滤原因，不输出任何条目文字。
import { formatLoreReport, loadLore, verifyLoreChecksums, resolveLoreDir } from "../lib/lore";

const species = process.argv[2] ?? "cat";
const { report } = loadLore(species);
console.log(formatLoreReport(report));

const mismatches = verifyLoreChecksums(resolveLoreDir(species));
if (mismatches.length > 0) {
  console.error(`校验和不一致：${mismatches.map((m) => m.file).join("、")}`);
  process.exitCode = 1;
} else {
  console.log("数据文件校验和：一致");
}
