# fixtures

各线程开发时用的样例数据，不等别的线程。全部通过 `lib/contracts` 的 schema 校验（`tests/fixtures.test.ts`）。

## 猫样例 `fixtures/cat/`

| 目录 | 生日模式 | 说明 |
|---|---|---|
| `exact/` | 精确日期 | 雪团，母，2021-06-15；识别完整（status ok），三条命中 |
| `year-month/` | 只知年月加到家日 | 铁蛋，公，2023 年 3 月，到家日 2023-05-20；日柱为代用，带交节提示；识别部分（status partial），含一条部分命中 |
| `adoption/` | 到家日 | 小满，不详，到家日 2024-02-04（恰逢立春，演示交节日标注）；没有照片，用户手选（status manual） |

每个目录里：

| 文件 | 内容 |
|---|---|
| `input.json` | PetInput |
| `chart.json` | ChartJSON |
| `features.json` | FeaturesJSON |
| `lore.json` | LoreResult（命中条文，引文逐字取自古籍数据） |
| `reading.json` | 完整的 ReadingJSON（generatedBy 为 llm） |
| `reading-degraded.json` | 规则版 ReadingJSON（generatedBy 为 rules，degradedReason 为 timeout） |
| `record.json` | GET 记录接口的响应（ReadingRecord，status 为 ready） |
| `events.ndjson` | 解读流的完整事件序列：lore、多个 delta、reading、done |
| `events-degraded.ndjson` | 降级流：lore、部分 delta、degraded、规则版 reading、done |

另有 `fixtures/cat/features-rejected.json`（照片被拒，质检原因码两个）与 `features-empty.json`（没有照片、尚未手选）。

## 使用

- 页面与测试：`import { catFixtures } from "@/fixtures"`，JSON 已带类型。
- 服务端与测试读事件流：`import { readFixtureEvents } from "@/fixtures/node"`。
- 事件流可直接回放给前端：每行一个 `{ type, data }`。

## 注意

- 盘面的干支、十神、纳音来自 tyme4ts，旺相休囚死与冲合刑害是简化口径，**是示例数据**。T3 的 `computeChart` 合并后，以它的输出为准重新生成。
- 解读文字是样例措辞，不代表最终提示词与短语库的输出。
- 重新生成：`npx tsx scripts/build-fixtures.ts`（输出确定，重复运行无差异）。
