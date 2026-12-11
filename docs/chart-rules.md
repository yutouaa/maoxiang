# 排盘规则（T3）

`lib/chart/` 是排盘引擎：生日进去，三柱、盘面事实、流年流月出来。纯函数，没有模型、没有 UI、没有物种语义。
底层是 tyme4ts 1.5.6（MIT，精确固定版本，不带 `^`）。lunar-javascript 与 astronomy-engine 只在 devDependencies 里做对拍，不进运行时。

## 1. 接口

```ts
import { computeChart, computeFlow, createChartEngine } from "lib/chart";

computeChart(input: PetInput, clock: Clock): ChartJSON       // 返回的盘面已含 flow
computeFlow(chart: ChartJSON, clock: Clock): ChartJSON["flow"] // 只重算流年流月
createChartEngine(): ChartEngine                                // 契约里的 ChartEngine，T1 按需创建
```

- 类型全部来自 `lib/contracts`（契约 v1）。`Clock` 是 `{ now(): Date }`，由调用方注入，引擎内部从不读系统时间；测试与回放用契约里的 `fixedClock("2026-12-10T09:58:10Z")`。
- `computeChart` 只读 `species` 与 `birth`。名字、性别与排盘无关，不进引擎，也不会出现在输出里。
- 输入不合法抛 `ChartInputError`（跨模块判断请用 `isChartInputError(e)`，生产构建里同一个类可能被打进多个 chunk，`instanceof` 会失灵），`message` 是可直接展示的中文，`code` 是 `invalid_input`、`invalid_date`、`out_of_range`、`future_date`、`adoption_in_future`、`adoption_before_birth` 之一。
  结构校验（`petInputSchema`）与时钟规则（`checkPetInputAgainstClock`）在编排层已经做过；引擎再防御一次，时钟规则直接调用契约里的同一个函数，不另写一份。
- 同样的输入与时钟，输出逐字节一致（测试重复 100 次）。输出逐个通过 `chartSchema`（strict）。

## 2. 时间与时区

- 一律按北京时间（Asia/Shanghai，固定 UTC+8）。「今天」「现在」都由 `clock.now()` 加 8 小时得出，只用 UTC 取值函数，所以服务器时区是 UTC、洛杉矶或任何别的，结果都一样（测试里切换五个时区逐字节比对）。
- 中国自 1991 年起没有夏令时，而「现在」只会落在那之后，所以固定偏移是准确的，不依赖 ICU 时区数据。
- 引擎支持的最早年份是 1900；契约在入口把出生年份收窄到 1990 到 2100。不能晚于今天（北京时间）。

## 3. 年界与月界

- 年柱以**立春**为界，月柱以十二个**节**为界：小寒（丑月）、立春（寅）、惊蛰（卯）、清明（辰）、立夏（巳）、芒种（午）、小暑（未）、立秋（申）、白露（酉）、寒露（戌）、立冬（亥）、大雪（子）。中气（冬至、大寒等）不换月，也不会被标成交节日。
- 交接精确到秒，由 tyme4ts 的 `SolarTerm` 给出。

## 4. 没有出生时刻：正午起算与交节日标记

用户只填日期，没有时辰，所以**只出年、月、日三柱，`pillars.hour` 恒为 `null`**。

tyme4ts 按「日」取三柱（`SolarDay.getSixtyCycleDay`）会把交节当天整天算进新月新年：2024-02-04 立春（16:27 交节）得甲辰 丙寅 戊戌，但 2024-02-04 上午出生的猫其实还属癸卯 乙丑。两种取法在约一半的交节日（每年约 6 天）结果不同。

所以：

1. 所有日期都用**当天 12:00** 起算（`SolarTime` → `SixtyCycleHour`），年柱、月柱以交节时刻是否早于 12:00 为准。
2. 当天若有「节」交接，`boundary.jieDay = true`，并给出 `term`（节名）与 `termTime`（交节时刻，ISO 8601，`+08:00`）。`boundary.assumption` 恒为 `"noon"`。
3. 受影响的柱（月柱；立春日还有年柱）的 `confidence` 降一档，并在 `note` 里写明交节前后各是什么：`当天立春交节（16:27），无出生时刻，按正午起算；交节前年柱癸卯，交节后甲辰。`
4. 子时不处理：没有时刻，日柱只按公历日期取，不存在「晚子时算次日」的问题。

交节时刻最贴近正午的例子：2025-11-07 立冬 12:04、2024-06-05 芒种 12:09，两者都晚于 12:00，正午起算归旧月。

## 5. 三种生日模式

| 模式 | 年柱 | 月柱 | 日柱 | 说明 |
|---|---|---|---|---|
| `exact` 精确日期 | 当天正午 | 当天正午 | 当天正午 | `source=birth`，`confidence=high`；交节日见下 |
| `year_month` 只知年月 | 当月参照日 | 当月参照日 | **到家日**的日柱 | 年、月 `source=birth`；日柱 `source=substitute`，`confidence=low` |
| `adoption` 到家日 | 到家日 | 到家日 | 到家日 | 三柱 `source=adoption`，`confidence=medium`（到家日盘不是出生盘） |

可信度表（表驱动测试 `tests/chart/pillars.test.ts` 逐行覆盖）：

| 情形 | 年柱 | 月柱 | 日柱 |
|---|---|---|---|
| exact，非交节日 | high | high | high |
| exact，交节日（非立春） | high | medium | high |
| exact，立春日 | medium | medium | high |
| year_month，非 2 月 | high | medium | low |
| year_month，2 月 | medium | medium | low |
| adoption，非交节日 | medium | medium | medium |
| adoption，交节日（非立春） | medium | low | medium |
| adoption，立春日 | low | low | medium |

只知年月时：

- 参照日取当月 **15 日**：全年十二个节都落在每月 3 到 9 日，15 日一定在当月的节之后。
- 若出生月就是**本月**，参照日取 `min(15, 今天)`：猫不可能生在未来。例：今天 12-05、大雪在 12-07，则「2026 年 12 月」的月柱取大雪之前的己亥，而不是 15 日的庚子。
- 每个公历月恰有一个节，所以月柱一定有「当月交节」提示：`warnings` 写明节名与交节日，`pillars.month.note` 写明交节前后的月柱。2 月（立春在 2 月）年柱也一样。
- `boundary.jieDay` 恒为 `false`（没有出生日可言），`boundary.term` 与 `termTime` 给的是**当月的节**。

`adoption` 模式下 `warnings` 恒有一条「未知出生日期：三柱均按到家日起盘（到家日盘），不是出生盘。」

## 6. 盘面事实

- **五行分布** `elements`：三柱六个字（三天干三地支）各计一次，五个键齐全，总和恒为 6。不含藏干，不含时柱。
  地支五行：子亥水，寅卯木，巳午火，申酉金，辰戌丑未土。
- **十神** `tenGod`：每柱天干相对日干；日柱本身为 `null`。名称沿用 tyme4ts：比肩、劫财、食神、伤官、偏财、正财、七杀、正官、偏印、正印（七杀即偏官）。
- **纳音** `nayin`：六十甲子纳音，直接取 tyme4ts，测试对照独立手工表 60 项。
- **日主** `dayMaster`：日干、五行、阴阳（`yin`/`yang`）、旺相休囚死 `seasonState`。
- **旺相休囚死**（按月令）：月令五行取月支本气——寅卯木、巳午火、申酉金、亥子水，辰戌丑未一律按土。
  同月令五行为**旺**；月令所生为**相**；生月令者为**休**；克月令者为**囚**；月令所克为**死**。
  例：日主土、月支寅（木旺）→ 土被木克，为死；日主火、月支丑（土旺）→ 火生土，为休。

## 7. 流年、流月

`computeFlow(chart, clock)` 取「此刻」所在的干支年（立春为界）与干支月（节为界）。「现在」是确定的时刻，所以**精确到秒**，不用正午假设：交节日当天以交节时刻前后为准。

每项 `FlowItem`：

- `ganzhi`：流年、流月干支。
- `tenGod`：流干相对日主的十神。
- `relations`：流支与命局**年、月、日三柱地支**的关系标记，没有文案：`{ type: "冲" | "合" | "刑" | "害" | "破", with: "year" | "month" | "day" }`。顺序：年柱、月柱、日柱；同一柱内按 冲、合、刑、害、破。
- `from` / `to`：本周期开始的交节日，与**下一个**周期开始的交节日（`YYYY-MM-DD`，北京时间），两端都含。周期在 `from` 当天的交节时刻开始、在 `to` 当天的交节时刻结束，所以 `asOf` 一定落在 `[from, to]` 里。例：2026 年 12 月 10 日，流月 `from=2026-12-07`（大雪）、`to=2027-01-05`（小寒）；流年 `from=2026-02-04`、`to=2027-02-04`。
  注意 `to` 不是「最后一整天」：2027-01-05 的 22:09 之前仍属这个月，之后才换月。要展示「至某月某日」时，把它当作交节日来写（「至小寒」）更不容易误导。
- `asOf`：计算用的日期（`YYYY-MM-DD`，北京时间），契约只留日期。交节日当天用的是精确时刻，不是整天，所以那一天以 `ganzhi` 为准，别用 `asOf` 反推干支。

关系表（只做地支与地支）：

| 类型 | 取法 |
|---|---|
| 冲 | 子午、丑未、寅申、卯酉、辰戌、巳亥 |
| 合 | **六合**：子丑、寅亥、卯戌、辰酉、巳申、午未（不做三合、半合） |
| 刑 | 寅巳申、丑未戌两两成刑；子卯相刑；辰、午、酉、亥与同支相遇为自刑 |
| 害 | 子未、丑午、寅巳、卯辰、申亥、酉戌 |
| 破 | 子酉、丑辰、寅亥、卯午、巳申、未戌 |

冲、合、害三张表与 tyme4ts 的 `getOpposite`、`getCombine`、`getHarm` 逐项一致（测试对照）；刑、破 tyme4ts 没有，自写。同一对地支可能同时有几种关系，全部给出，例如寅申既冲又刑，寅亥既合又破。

## 8. 被屏蔽的断语键 `masked`

没有时柱，下面这些断语不能下结论。键名由引擎定义，解读层（`species/<id>/rules`）按键屏蔽：

`hour.pillar`、`hour.tenGod`、`hour.nayin`、`hour.relations`、`stage.lateLife`、`palace.offspring`

输出里除 `pillars.hour: null` 之外，不允许再出现任何含 `hour` 的键（测试对四种样例做深度扫描）；说明文字里也不出现「时柱」。

## 9. 输入校验

| 情形 | 错误码 |
|---|---|
| 缺物种、缺生日、未知生日模式、年月日不是整数、只知年月时缺到家日 | `invalid_input` |
| 不是真实日期（2 月 30 日、非闰年 2 月 29 日、13 月） | `invalid_date` |
| 早于 1900 年 | `out_of_range` |
| 出生日晚于今天（北京时间）；只知年月时晚于本月 | `future_date` |
| 到家日晚于今天（`adoption` 模式，或只知年月时的到家日） | `adoption_in_future` |
| 只知年月时，到家日早于出生年月 | `adoption_before_birth` |

后三行由契约的 `checkPetInputAgainstClock` 判定，引擎原样转成 `ChartInputError`（取第一条问题）。

今天出生、到家日是今天、到家日与出生年月同月都合法。提醒与说明文字里不回显用户填写的完整日期。

## 10. 与契约 v1 的对应

引擎输出与 `lib/contracts/chart.ts` 的 `chartSchema` 逐字段对应，测试里对 50 多个样例逐个 `safeParse`（strict，多一个字段就失败）。契约没写死、由引擎定义的含义：

1. `elements` 是**计数**：三柱六个字各计一次，总和恒为 6。
2. `boundary.term`、`termTime`：`exact` 与 `adoption` 只在 `jieDay=true` 时出现；`year_month` 恒出现（当月的节），而 `jieDay` 恒为 `false`。
3. `FlowItem.from`、`to` 两端都是交节日（含），见第 7 节。`flow.asOf` 只有日期。
4. `Pillar.confidence` 与 `note` 的取值见第 5 节；`note` 只在有话要说时出现。
5. `masked` 的键名由引擎定义（第 8 节）。
6. 十神沿用 tyme4ts 的名字，已核对与契约的 `TEN_GODS` 一致（七杀不叫偏官）；tyme4ts 若返回契约之外的名字，引擎直接报错，不悄悄放行。

## 11. 已知限制与取舍（请确认）

- 土旺：辰戌丑未整月按土旺，不拆「土旺用事 18 天」。
- 五行分布只数天干地支共 6 个字，不计藏干，也不按月令加权。
- 六合只做地支两两相合，不做三合局、半合。
- `adoption` 模式整体 `medium`：到家日盘不是出生盘，但日期本身是确定的。
- 不做：大运、神煞、藏干、时柱衍生的一切、任何文案。

## 12. 对拍与测试

- `npm test`：全部测试；覆盖率：`npx vitest run --coverage --coverage.include="lib/chart/**"`（`lib/chart` 语句覆盖 98% 以上）。
- 独立手算口径 `tests/chart/oracle.ts`：不调用 tyme4ts，用 astronomy-engine 求交节时刻、五虎遁推月干、以 2000-01-01 戊午日推日柱、手工十神表与纳音表。
  2024–2026 全部 36 个节的前一天、当天、后一天，以及这三年逐日（1000 多天）都与之一致。
- `docs/chart-crosscheck.md` 由 `npm run chart:crosscheck` 生成：与 lunar-javascript 对拍 1000 个随机日期、全部 444 个交节日、1000 个随机流年流月时刻，差异为 0；按日取法的差异全部是正午之后交节的交节日，已逐条解释。tyme4ts 的交节时刻与 astronomy-engine 相差最大 52 秒（1990–2026）。
- **交节时刻的验收依据**：任务书原要求再对拍香港天文台节气表（至少 24 个样本）。该表没有取到，项目决定不再补，改以 astronomy-engine 的独立对照作为替代验收依据：
  它直接求太阳视黄经到 285°、315° 等的时刻，与万年历一系的算法无关；1990–2026 年全部 444 个节，tyme4ts 与它最大相差 52 秒，平均 11.4 秒，均在一分钟以内，
  不改变任何「前一天、当天、后一天」的归属，也不改变正午起算的判定（离正午最近的 2025-11-07 立冬 12:04 与 2024-06-05 芒种 12:09 分别相差 11 秒与 0 秒）。
  逐项数据与误差统计见 `docs/chart-crosscheck.md` 第 4 节，由 `tests/chart/crosscheck.test.ts` 在 CI 里守住（偏差超过 60 秒即失败）。
