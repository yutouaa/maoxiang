/**
 * 看一个账号的点数，或给它加减点数（支付还没接，本机试用时靠它补点）。
 *
 *   npm run credits -- 13800138000        看余额与最近的明细
 *   npm run credits -- 13800138000 27     加 27 点
 *   npm run credits -- 13800138000 -5     扣 5 点
 *
 * 账号要先登录过一次。数据库与密钥用站点同一套配置（环境变量，或仓库根目录的 .env.local）；服务开着时也能跑。
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { loadAuthConfig, maskPhone, normalizePhone, resolveSecret } from "../lib/auth";
import { systemClock } from "../lib/contracts";
import { createCreditLedger, isCreditError } from "../lib/credits";
import { loadPlatformConfig } from "../lib/platform/config";
import { openDatabase } from "../lib/platform/sqlite";

const envFile = path.resolve(import.meta.dirname, "..", ".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

function fail(message: string, code = 1): never {
  console.error(message);
  process.exit(code);
}

const [rawPhone, rawPoints] = process.argv.slice(2);
const phone = normalizePhone(rawPhone ?? "");
if (!phone) fail("用法：npm run credits -- <手机号> [加多少点，负数是扣]", 2);
const points = rawPoints === undefined ? null : Number(rawPoints);
if (points !== null && (!Number.isSafeInteger(points) || points === 0)) fail("点数要是非零的整数。", 2);

const file = loadPlatformConfig().databasePath;
if (file !== ":memory:" && !existsSync(file)) fail(`还没有数据库文件 ${file}，先把站点跑起来登录一次。`);
const db = openDatabase(file);
const user = db.prepare('SELECT id FROM "user" WHERE phoneNumber = ?').get(phone) as { id: string } | undefined;
if (!user) fail(`${maskPhone(phone)} 还没有登录过，先在站点上登录一次。`);

const ledger = createCreditLedger({ db, secret: resolveSecret(db, loadAuthConfig()), clock: systemClock });
if (points !== null) {
  try {
    ledger.grant(user.id, { kind: "adjust", points, key: `adjust:${randomUUID()}` });
  } catch (e) {
    if (isCreditError(e)) fail(`扣不了这么多：现在只有 ${e.balance} 点。`);
    throw e;
  }
}
console.log(`${maskPhone(phone)} 现在有 ${ledger.balance(user.id)} 点。`);
for (const e of ledger.entries(user.id, 10)) console.log(`${e.at}  ${e.kind.padEnd(8)} ${String(e.delta > 0 ? `+${e.delta}` : e.delta).padStart(5)}  余 ${e.balanceAfter}`);
db.close();
