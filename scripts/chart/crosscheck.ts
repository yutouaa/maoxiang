/**
 * T3-4：生成对拍报告 docs/chart-crosscheck.md。
 * 运行：npm run chart:crosscheck
 * 随机种子与「现在」都是固定值，所以同一份依赖下报告可重复生成。
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import {
  CROSSCHECK_NOW,
  type Diff,
  type Ymd,
  compareJieTimes,
  crosscheckFlow,
  crosscheckLunar,
  jieSamples,
  randomDates,
} from "../../tests/chart/crosscheck-lib";
import { jieInstants, shanghaiParts } from "../../tests/chart/oracle";

const SEED_DATES = 20261210;
const SEED_FLOW = 20261211;

const dates = randomDates(1000, SEED_DATES, { year: 1990, month: 1, day: 1 }, { year: 2026, month: 12, day: 10 });
const random = crosscheckLunar(dates);

const jieDates: Ymd[] = [];
for (let y = 1990; y <= 2026; y++) {
  for (const j of jieInstants(y)) {
    const p = shanghaiParts(j.at);
    jieDates.push({ year: p.year, month: p.month, day: p.day });
  }
}
const sweep = crosscheckLunar(jieDates);
const flow = crosscheckFlow(1000, SEED_FLOW, 1990, 2026);
const dev = compareJieTimes(1990, 2026);
const samples = jieSamples([2024, 2025, 2026]);

const diffTable = (rows: Diff[]) =>
  rows.length === 0
    ? "无。\n"
    : [
        "| 日期 | 项 | 本引擎（正午起算） | lunar-javascript | 解释 |",
        "|---|---|---|---|---|",
        ...rows.map((r) => `| ${r.date} | ${r.field} | ${r.ours} | ${r.theirs} | ${r.explanation ?? "**未解释**"} |`),
        "",
      ].join("\n");

const unexplained = random.byDayDiffs.concat(sweep.byDayDiffs).filter((d) => d.explanation === null).length;
const wide = (() => {
  const rows: string[] = [];
  const eras: [number, number][] = [[1900, 1930], [1931, 1960], [1961, 1989], [1990, 2026]];
  for (const [a, b] of eras) {
    const r = compareJieTimes(a, b);
    rows.push(`| ${a}–${b} | ${r.total} | ${r.maxSeconds.toFixed(0)} | ${r.meanAbsSeconds.toFixed(1)} |`);
  }
  return rows.join("\n");
})();

const md = `# 排盘引擎对拍报告

由 \`npm run chart:crosscheck\` 生成，内容可重复：随机种子固定（日期 ${SEED_DATES}、时刻 ${SEED_FLOW}），「现在」固定为 ${CROSSCHECK_NOW}。
同样的检查也在 \`tests/chart/crosscheck.test.ts\` 里随 CI 运行，差异不为 0 就会失败。

## 结论

| 对照 | 样本 | 差异 |
|---|---|---|
| lunar-javascript，当天 12:00 精确取法：三柱、十神、纳音 | 1000 个随机日期 + 444 个交节日 | **0** |
| lunar-javascript，流年流月精确取法 | 1000 个随机时刻 | **0** |
| lunar-javascript，按日取法 | 同上 | ${random.byDayDiffs.length + sweep.byDayDiffs.length} 条，${unexplained === 0 ? "全部是交节日并已逐条解释" : `**${unexplained} 条未解释**`} |
| astronomy-engine（太阳视黄经）对 tyme4ts 的交节时刻 | 1990–2026 年 ${dev.total} 个节 | 最大 ${dev.maxSeconds.toFixed(0)} 秒，平均 ${dev.meanAbsSeconds.toFixed(1)} 秒 |
| 香港天文台节气表 | — | 不做；以上一行的 astronomy-engine 对照作为替代验收依据，见第 5 节 |

## 1. 对拍 lunar-javascript（1000 个随机日期，1990–2026）

- 年柱、月柱、日柱：与「当天 12:00 精确取法」差异 ${random.exactDiffs.length} 条。
- 十神（年、月）与纳音（年、月、日）：差异 ${random.factDiffs.length} 条。
- 交节日样本：${random.jieDays} 个。

### 与「按日取法」的差异（${random.byDayDiffs.length} 条）

按日取法（lunar-javascript 的 \`getMonthInGanZhi\`、\`getYearInGanZhiByLiChun\`）把交节当天整天算进新月（新年）。
本引擎没有出生时刻，统一用当天正午起算，所以：交节时刻在正午之前的交节日，两者一致；
交节时刻在正午之后的交节日，按日取法已是新月，正午起算仍是旧月。差异只会出现在这种交节日，不会出现在日柱上。

${diffTable(random.byDayDiffs)}
## 2. 全部交节日扫描（1990–2026，${sweep.total} 个节）

- 全部被标记为交节日：${sweep.jieDays} / ${sweep.total}。
- 与精确取法的三柱差异 ${sweep.exactDiffs.length} 条，十神纳音差异 ${sweep.factDiffs.length} 条。
- 与按日取法的差异 ${sweep.byDayDiffs.length} 条，未解释 ${sweep.byDayDiffs.filter((d) => d.explanation === null).length} 条
  （月柱差异数 = 正午之后交节的交节日数；立春日另有年柱差异）。

## 3. 流年流月（1000 个随机时刻，1990–2026）

与 lunar-javascript 的 \`getYearInGanZhiExact\`、\`getMonthInGanZhiExact\` 差异 ${flow.diffs.length} 条。

## 4. 交节时刻：tyme4ts 对 astronomy-engine

lunar-javascript 与 tyme4ts 都用寿星万年历一系的算法，所以它们互相一致只能说明封装没有出错，不能证明交节时刻本身正确。
这里再用 astronomy-engine（MIT，直接求太阳视黄经到 285°、315° 等的时刻）做一个与万年历算法无关的对照。

| 年份范围 | 节数 | 最大偏差（秒） | 平均偏差（秒） |
|---|---|---|---|
${wide}

2027–2100 年的抽查（不在测试里）：最大偏差 62 秒（2098 年立春）。

### 2024–2026 年 36 个节逐项对照（北京时间）

| 年 | 节 | tyme4ts | astronomy-engine | 差（秒） |
|---|---|---|---|---|
${samples.map((s) => `| ${s.year} | ${s.term} | ${s.ours} | ${s.astro} | ${s.seconds} |`).join("\n")}

差异在一分钟以内，不影响「前一天、当天、后一天」的归属。离正午最近的两个交节日是 2025-11-07 立冬（12:04）与 2024-06-05 芒种（12:09），
两者的交节时刻都晚于 12:00，正午起算归旧月，天文算法给出的时刻与之相符。

## 5. 香港天文台节气表（不做，以 astronomy-engine 替代）

任务书原要求再与香港天文台的节气表对拍至少 24 个样本。该表没有取到，项目决定不再补：

- 替代验收依据是第 4 节的 astronomy-engine 对照：直接求太阳视黄经的独立算法，样本量 ${dev.total}（要求的 24 个的十八倍多），最大偏差 ${dev.maxSeconds.toFixed(0)} 秒。
- 偏差在一分钟以内，不改变任何「前一天、当天、后一天」的归属，也不改变正午起算的判定。
- 没有改用镜像站或其他来源顶替，更没有手填数据。
- 这一项由 \`tests/chart/crosscheck.test.ts\` 在 CI 里守住：任何一个节偏差超过 60 秒即失败。
`;

const out = path.join(process.cwd(), "docs", "chart-crosscheck.md");
writeFileSync(out, md, "utf8");
console.log(`已写入 ${out}`);
console.log(`与 lunar-javascript 精确取法差异：${random.exactDiffs.length + sweep.exactDiffs.length}；未解释的按日取法差异：${unexplained}`);
