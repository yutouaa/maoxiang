# 契约 v1（contracts-v1）

> 以 `lib/contracts` 的代码为准，本文是它的说明。改契约走带 `contract` 标签的 PR，只由 T1 合并；加可选字段不升版本，破坏性变更升 `schemaVersion`。
> 所有线程只依赖 `lib/contracts`，开发时用 `fixtures/`（见 `fixtures/README.md`），不等别的线程。

## 1. 模块一览

| 文件 | 内容 |
|---|---|
| `common.ts` | `SCHEMA_VERSION`、物种标识、五行、十神、干支、日期格式、`Clock`、`ModelInfo` |
| `pet.ts` | `PetInput`（三种生日模式、名字规则、日历日校验）；年份与名字长度上限在不依赖 zod 的 `pet-limits.ts`，由本文件重新导出 |
| `input-rules.ts` | 与时钟有关的输入规则：`checkPetInputAgainstClock`、`todayInShanghai` |
| `chart.ts` | `ChartJSON`、`Pillar`、`FlowItem` |
| `features.ts` | `FeaturesJSON`、质检原因码 `PHOTO_REASONS`、`featuresEditRequestSchema` |
| `lore.ts` | `LoreEntry`、`LoreHit`、`LoreResult` |
| `reading.ts` | `ReadingJSON`、`checkReadingInvariants`（引文不变式）、`quotedSpans` |
| `record.ts` | `ReadingRecord`（GET 记录的响应）、`PublicInput`、结果编号 |
| `events.ts` | 解读流事件、NDJSON 编码与增量解析、`readEventStream`、`checkEventSequence` |
| `api.ts` | 接口路径、`X-Delete-Token`、照片上限、创建与改特征的响应；路径与常量在不依赖 zod 的 `api-paths.ts`，由本文件重新导出 |
| `errors.ts` | 错误码表、HTTP 状态、`{ error: { code, message } }` |
| `adapters.ts` | 各模块接口：`ChartEngine`、`VisionAdapter`、`LoreMatcher`、`ReadingWriter`、`ContentSafety`、`ModelAdapter`、`ModelError`（判断用 `isModelError`，别用 `instanceof`） |

所有顶层 JSON 契约（`PetInput`、`ChartJSON`、`FeaturesJSON`、`LoreResult`、`ReadingJSON`、`ReadingRecord`）都带 `species` 与 `schemaVersion`，`tests/contracts.test.ts` 逐个检查。对象一律严格（多余字段拒绝），所以「输出里不得出现时柱衍生字段」由 schema 本身保证。

## 2. 编排 API

流程分步，解读最贵，放在用户确认识别结果之后。`{species}` 必须是注册表里启用的物种，否则 404 `unknown_species`。

| 步骤 | 请求 | 响应 |
|---|---|---|
| 1 建草稿并排盘 | `POST /api/{species}/readings`，body 是 `PetInput` | 200 `{ id, deleteToken, expiresAt, chart }`（`createReadingResponseSchema`） |
| 2 上传照片（可选） | `POST /api/{species}/readings/{id}/photo`，multipart，字段 `photo`（前端已压到长边 ≤ 1280 px、去 EXIF 的 JPEG；服务端另接受 png、webp，上限 2 MB） | 200 `FeaturesJSON`。质检不过也是 200，`status` 为 `rejected`，`quality.reasons` 是原因码 |
| 3 手改特征 | `PUT /api/{species}/readings/{id}/features`，body `{ features: [{ feature, value }] }` | 200 `{ features: FeaturesJSON, lore: LoreResult }`。**全量替换**：提交的就是最终清单；特征名或取值不在词表里 400 `invalid_features` |
| 4 生成解读 | `POST /api/{species}/readings/{id}/reading`，无 body | `application/x-ndjson` 事件流（第 3 节）。已完成的记录再 POST 会重放，不再调模型 |
| 5 取记录 | `GET /api/{species}/readings/{id}` | 200 `ReadingRecord`（刷新恢复、结果页、分享页） |
| 6 删除 | `DELETE /api/{species}/readings/{id}`，header `X-Delete-Token` | 204；凭证不对 403 `forbidden`；已删除或过期再读返回 404 |

- 结果页与分享链接：`/{species}/r/{id}`（`resultPath`）。链接只带结果编号，不带生日。
- `deleteToken` 只在创建时返回一次，服务端只存哈希。
- **步骤 2、3、4 只认起盘的人**：结果在登录的账号名下，或请求带着 `X-Delete-Token`（创建时返回的那个）。都不满足是 403 `forbidden`；编号会随分享链接流出去，光有编号只能读。写好的结果再 POST 步骤 4 只是重放，不核对。前端由 `components/api/client.ts` 的 `ownerHeaders` 自动带上。
- `GET` 返回的 `input` 是 `{ name, sex, mode }`，**不含生日**；三柱已足够展示。
- 步骤 2 之前可以直接做步骤 3（没有照片，纯手选）：此时 `features.status` 为 `manual`，`quality` 为 `null`。
- 非流式错误统一 JSON：`{ "error": { "code": "...", "message": "中文，可直接展示" } }`，状态码见下表。

### 错误码

判断错误是不是 `ContractError`、`ModelError` 一律用 `isContractError(e)`、`isModelError(e)`，**不要用 `instanceof`**：生产构建会把同一个模块打进多个 chunk，类不再是同一个，`instanceof` 会失灵（曾让所有契约错误变成 500）。

| code | HTTP | 含义 |
|---|---|---|
| `invalid_input` | 400 | 请求体不符合契约，或违反输入规则（未来日期、到家日晚于今天、到家日早于出生月） |
| `unknown_species` | 404 | 物种不存在或未启用 |
| `not_found` | 404 | 记录不存在、已删除或已过期 |
| `forbidden` | 403 | 不是起盘的人，或删除凭证不对 |
| `conflict` | 409 | 状态不允许（如解读正在生成） |
| `invalid_features` | 400 | 特征名或取值不在该物种词表里 |
| `photo_too_large` | 413 | 照片超过上限 |
| `photo_unreadable` | 422 | 照片无法解码 |
| `rate_limited` | 429 | 每日次数（登录了的按账号、没登录的按来源）或全局并发限，带 `Retry-After` |
| `internal` | 500 | 未预期的服务端错误 |

**没有一项故障变成 5xx**：模型 500、超时、JSON 非法、审核失败、限流（解读额度）、预算超，都返回可展示的结果——盘面加条文加降级标记（`degraded` 事件与 `generatedBy: "rules"`）。

### 质检原因码（`PHOTO_REASONS`）

界面文案按 `photo.reason.<code>` 取键。`not_target`（不是目标物种）、`multiple_subjects`（不止一只）、`person_in_frame`（有人入镜）、`too_small`（主体太小）、`blurry`（不清晰）、`not_frontal`（不是正脸）、`unsafe_content`（模型自检判定不宜内容）、`unreadable`（无法解码）、`check_unavailable`（质检或自检超时、模型不可用）。后两类与 `unsafe_content` 都是「失败即关闭」：拒绝该图，不影响手选。

## 3. 解读事件流

每行一个 `{ "type": ..., "data": ... }`。

| type | data | 说明 |
|---|---|---|
| `lore` | `LoreResult` | 第一个事件：命中的条文（只含可展示集） |
| `delta` | `{ sectionKey, text }` | 已替换占位符的文本片段，流式展示用 |
| `reset` | `{ reason: "critic_retry" \| "model_retry" }` | 客户端清空已收到的全部 delta（重试前发） |
| `degraded` | `{ reason, fallback: "rules" }` | 本次改用规则版。客户端丢弃已收到的 delta，以随后的 `reading` 为准 |
| `reading` | `ReadingJSON` | 完整、已通过校验的解读，是**最终权威版本** |
| `error` | `{ code, message }` | 可展示的错误；之后没有别的事件 |
| `done` | `{ id, shareUrl }` | 结束 |

文法：`lore → ( delta | reset )* → [ degraded ] → reading → done`，或在任意位置以 `error` 结束。`checkEventSequence(events)` 返回违规描述，编排层、解读模块、fixtures 的测试共用。

- 降级：`degraded` 之后的 `reading` 必须是 `generatedBy: "rules"`，且 `degradedReason` 写明原因（`model_error`、`timeout`、`critic`、`budget`）；没发 `degraded` 却给规则版同样违规。
- `lib/contracts` 提供浏览器与服务端通用的 `readEventStream(response.body)`（异步迭代出事件，多字节汉字被切开也能解码）、`NdjsonEventParser`、`encodeEvent`、`parseEventLine`。

### 引文占位符协议

- 模型只写 `〔引:条文编号〕`，**不得输出引文原文**，正文里也不得出现「」。
- 代码（T5 的流式替换器）把占位符替换成 `「原文」`，原文逐字取自古籍数据的 `quote`；编号不在本次命中里的占位符直接删除。
- 因此 `ReadingJSON` 的块文本里，「」片段只可能是代码插入的引文：classic 块的「」片段必须依次等于 `citeIds` 对应条文的 `quote`，derived 块没有「」。`checkReadingInvariants(reading)` 检查这一点，也检查没有残留占位符。
- `citations` 给出每条引文的书名、来源层级（`layer`）与标记，供「引文展开」使用。
- 每个块都有依据标签：`classic`（有古籍引文）或 `derived`（据五行生克的推演）；没有引文的块只能是 `derived`。

## 4. 各契约的要点

**PetInput**：`{ schemaVersion: 1, species, name, sex, birth }`。`name` 去空白后 1 到 12 个码点，不含控制字符；`sex` 为 `male`、`female`、`unknown`；`birth` 三种模式：

- `exact`：`{ year, month, day }`，三柱按生日；
- `year_month`：`{ year, month, adoption: { year, month, day } }`，年月柱按当月 15 日，日柱用到家日代用；
- `adoption`：`{ year, month, day }`，三柱都按到家日。

结构校验（`petInputSchema`）保证日期真实存在、年份 1990 到 2100；与时钟有关的规则由 `checkPetInputAgainstClock(input, now)` 检查：未来日期拒绝、到家日不得晚于今天、只知年月时到家日不得早于出生月。「今天」按 Asia/Shanghai 取，与服务器时区无关。

**ChartJSON**：`pillars.hour` 恒为 `null`；每柱带 `source`（`birth`、`adoption`、`substitute`）与 `confidence`；`boundary` 标注交节日（整天按正午起算，给节名与交节时刻）；`flow` 只给键（干支、十神、冲合刑害标记、起止日），文案由 T5 的短语库按键取；`masked` 列出因无时柱而屏蔽的断语键。`elements` 的数值含义由 T3 在 `docs/chart-rules.md` 里定义。

**FeaturesJSON**：`status` 为 `ok`（全部识别）、`partial`（部分识别，其余请确认）、`manual`（没有照片或识别失败，用户手选）、`rejected`（照片被拒）。`quality` 在没有分析过照片时为 `null`。特征名与取值必须属于该物种的词表。

**LoreResult**：`{ schemaVersion, species, hits: LoreHit[] }`。`LoreHit.quote` 逐字取自数据；`strength` 为 `full`（条件全满足）或 `partial`。隐藏与贬义条文在加载层就被过滤，不会出现。

**ReadingJSON**：四个分节 `overview`（命格总评）、`face`（面相）、`year`（今年）、`month`（本月）。`generatedBy` 为 `llm` 或 `rules`；`critic` 记录后置校验结果。

## 5. 适配器接口（`adapters.ts`）

| 接口 | 实现者 | 要点 |
|---|---|---|
| `ChartEngine` | T3 `lib/chart` | `computeChart(input, clock)` 返回含 `flow` 的完整盘面，同一输入逐字节一致；`computeFlow` 只重算流年流月 |
| `VisionAdapter` | T4 `lib/vision` | `analyze(species, photo, { signal })` 一次返回 `FeaturesJSON`；质检不过、不宜内容、超时一律用 `status` 表达，不抛业务异常 |
| `LoreMatcher` | T5 `lib/lore` | `match(species, features)` 返回 `LoreResult`；`isKnownFeatureValue` 校验手改的特征 |
| `ReadingWriter` | T5 `lib/reading` | `write(ctx)` 返回 `delta`、`reset`、`degraded`、`reading` 事件流，必以 `reading` 结束，任何失败都以规则版降级，不抛业务异常。`ctx.rulesOnly`（可选）有值时不调模型，直接发 `degraded{reason}` 加规则版 `reading`——编排层在每日预算用尽时用它（`reason` 为 `budget`） |
| `ContentSafety` | T1 | `checkText` 检查名字等自由文本；图片的自检在 `VisionAdapter` 里（`quality.safe`） |
| `ModelAdapter` | T1 `lib/platform` | OpenAI 兼容适配器，文本与看图共用。`complete`、`stream`；失败抛 `ModelError`（`timeout`、`http_error`、`empty_content`、`stream_interrupted`、`invalid_json`、`config`、`rate_limited`、`not_found`、`aborted`） |

约定：每个模块从 `lib/<模块>/index.ts` 导出 `create<接口名>(deps)` 工厂（如 `createReadingWriter({ model, clock })`），T1 在 `lib/platform` 里按 deps 注入并接线（T1-5）。模块之间只通过这些接口交互。

`ModelAdapter` 流式事件顺序：`delta*`，然后 `finish`（一次，`finishReason` 为 `length` 表示输出被截断），然后 `usage`（至多一次，中转站不给就不发）。请求的 `reasoning` 字段（`none` | `default`）控制推理：`none` 请求带 `reasoning_effort: "none"`、不加推理预算（看图与短文本明显更快）；缺省取该端点的环境变量 `LLM_REASONING`（缺省 `default`）、`VISION_REASONING`（缺省 `none`）。

`ModelAdapter` 细节：推理型模型的推理 token 计入 `max_tokens`，调用方只给期望的可见输出上限 `maxOutputTokens`，适配器自动加上推理预算（`LLM_REASONING_BUDGET`）；内容为空按失败处理（`empty_content`）并带上推理 token 数；超时与重试一次由适配器内部处理；日志只记状态码、耗时、token 用量。

## 6. 物种包（`lib/species`）

`species/<id>/pack.json` 是 T1 维护的物种定义：名称、称谓、寿命区间、年龄阶段、是否启用。注册表启动时扫描 `species/*/pack.json` 自动发现：**加一个物种只新增目录和数据，不改代码、不用登记**。

- `lib/species` 读文件系统，只能在服务端（路由处理器、服务端组件）使用，客户端组件不要 import；`lib/contracts` 是纯代码，两端都能用。
- `getSpeciesPack(species)` 取物种包，未知或未启用抛 `UnknownSpeciesError`（`unknown_species`，404）；`tryGetSpeciesPack`、`isKnownSpecies`、`listSpecies` 同理。
- `pack.readJson(relPath, schema?)` 读取并缓存物种目录里的 JSON；传了 `schema` 时校验结果也按（schema、路径）缓存，返回的是各请求共用的同一个**深冻结**对象，只读，要改请先复制（就地修改会当场抛 `TypeError`）；缓存跟着注册表走，`resetSpeciesRegistry` 之后重建；`pack.hasFile(relPath)` 问目录里有没有某个文件，结果同样按包缓存；`pack.resolve(...)` 取目录内路径（拒绝跳出目录）；`pack.parts` 标出各部分是否存在（`copy`、`features`、`lore`、`rules`、`vision`、`prompts`、`card`、`assets`），缺失的部分要能降级（古籍为空时解读退化成只有推演）。
- 目录名以 `_` 开头的是测试桩，生产不加载；测试里（`SPECIES_INCLUDE_FIXTURES=1`，vitest 已默认设置）可见。`species/_fixture-dog` 是狗桩：2 个特征、2 条假古籍，各线程在自己的 PR 里按各自格式补齐对应部分，保持 `tests/dog-stub.test.ts` 与（T1-3 起）整条流水线测试通过。
- 守卫：`npm run check:species` 扫描 `lib/`、`app/`、`components/`，按标识符单词匹配 `cat`、`dog`、`猫`、`狗`（`catch`、`concat`、`category` 不误伤，`catId`、`isCat`、`cat_id` 会命中），注释不查。`npm run check:species-isolation`（PR 上跑）：改 `species/dog/` 的 PR 不得同时改 `lib/`、`app/`、`components/`。

## 7. 与任务书附录 A、B 草案的差异

契约落成代码时做了这些调整，各线程请按本文与代码为准：

| 项 | 草案 | 契约 v1 |
|---|---|---|
| `PetInput` | 无 `schemaVersion` | 加 `schemaVersion: 1`（所有顶层契约一致） |
| `FeaturesJSON.quality` | 必填 | 可为 `null`（没有分析过照片）；`reasons` 是枚举 `PHOTO_REASONS` |
| `lore` 载荷 | `LoreHit[]` | `LoreResult = { schemaVersion, species, hits }` |
| `ReadingJSON` | 无降级原因；`citations` 无标记 | 加 `degradedReason`（llm 为 `null`，规则版必填）；`citations[].marker` 可选 |
| 事件载荷 | 各事件平铺 | 统一 `{ type, data }`；去掉 `chart`、`features` 事件（盘面由创建接口返回，识别结果由照片接口返回）；加 `reset`、`reading`；`done` 带 `shareUrl` |
| API | 只有事件流 | 6 个接口，见第 2 节（采纳 T2 的提议） |
| `ReadingRecord.input` | 无 | `{ name, sex, mode }`，不含生日 |
| `ModelStreamEvent` | `delta`、`usage` | `delta*`、`finish`、`usage?`（加 `finish`，让调用方知道输出是否被截断） |
| `ModelRequest` | 无推理开关 | 加可选 `reasoning: "none" \| "default"` |
| `ReadingContext` | 无 | 加可选 `rulesOnly: DegradeReason`（预算用尽时编排层要求只出规则版） |
