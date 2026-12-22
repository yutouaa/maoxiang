// 看用户改正识别结果的匿名计数：npx tsx scripts/feature-edits.ts <物种> [数据库文件]
// 数据库文件缺省用 DATABASE_PATH（与站点同一套配置）。
import { loadPlatformConfig } from "../lib/platform/config";
import { openDatabase } from "../lib/platform/sqlite";
import { createSqliteStore } from "../lib/platform/sqlite-store";

const [species, file] = process.argv.slice(2);
if (!species) {
  console.error("用法：npx tsx scripts/feature-edits.ts <物种> [数据库文件]");
  process.exit(2);
}
const db = openDatabase(file ?? loadPlatformConfig(process.env).databasePath);
const rows = createSqliteStore(db).featureEditCounts(species);
if (rows.length === 0) console.log("还没有改正记录。");
for (const r of rows) console.log(`${String(r.count).padStart(5)}  ${r.feature}：${r.from || "（没认出）"} → ${r.to || "（去掉）"}`);
db.close();
