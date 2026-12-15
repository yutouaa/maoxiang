# 平台层（lib/platform）

编排 API、模型适配器、mock 与运行时装配，归 T1。契约见 `docs/contracts.md`，这里讲「怎么接线、出了故障怎么办、怎么在没有密钥时跑通」。

## 目录

| 路径 | 作用 |
|---|---|
| `lib/platform/orchestrator.ts` | 编排器：创建、照片、手改特征、解读流、取记录、删除。不依赖具体实现，只依赖 `lib/contracts` 的接口 |
| `lib/platform/runtime.ts` | 按配置装配各模块，`getRuntime()` 取进程内单例；`createRuntime(overrides)` 供测试替换任何一块 |
| `lib/platform/route.ts`、`http.ts` | 路由外壳：统一错误体、NDJSON 响应、请求方标识（加盐哈希） |
| `lib/platform/config.ts` | 环境变量读取与校验（错误只列变量名，不回显值） |
| `lib/platform/log.ts` | 结构化日志与脱敏 |
| `lib/platform/model/` | `OpenAICompatibleAdapter`（live）、录制与回放、脚本化假模型、工厂 `createModelAdapters` |
| `lib/platform/mocks/` | 假的看图与写作器：只在 `mock` 模式（没有密钥、E2E、本地开发）用。**不写物种字面量**，狗桩物种也能跑通。排盘（`lib/chart`）与古籍匹配（`lib/lore`）是确定性代码，所有模式都用真实实现，没有 mock |
| `lib/platform/fallback-reading.ts` | 兜底解读：只用盘面与条文拼出，写作器出意外时由编排层使用 |
| `lib/platform/safety.ts` | 名字的内容安全 |
| `lib/platform/store.ts`、`guards.ts` | 存储、准入与预算的接口；`store.ts` 里有内存实现（单元测试用） |
| `lib/platform/sqlite.ts`、`sqlite-store.ts` | SQLite（`node:sqlite`）：打开、迁移（可重复执行，失败回滚）、结果存储 |
| `lib/platform/auth-http.ts` | 账号路由的 HTTP 辅助：带 Set-Cookie 的响应、请求体读取、来源检查。账号本身在 `lib/auth`，见 [auth.md](auth.md) |
| `lib/platform/limits.ts` | 请求准入：每个请求方每天各类请求的上限（落库）、照片与解读的全局并发上限（内存） |
| `lib/platform/budget.ts` | 每日 token 预算熔断（落库）与模型用量计量包装 |
| `instrumentation.ts` | 服务启动时装配运行时：配置不合法就直接失败，不等到第一个请求 |

## 模式（`MODEL_MODE`）

| 模式 | 用途 | 需要 |
|---|---|---|
| `mock` | 本地开发、E2E、没有密钥时。看图与写作用假实现（不调用模型），排盘与古籍匹配仍是真实的 | 无 |
| `replay` | CI：真实的看图、写作模块，配回放录制响应的假模型，不联网 | `MODEL_REPLAY_DIR` |
| `live` | 真实的看图、写作模块，调用中转站 | `LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL` |

各模块在 `lib/platform/runtime.ts` 的 `modules()` 里按模式选：

| 模块 | mock | replay、live |
|---|---|---|
| 排盘 `createChartEngine`（T3） | 真实 | 真实 |
| 古籍匹配 `createLoreMatcher`（T5） | 真实 | 真实 |
| 看图 `createVisionAdapter`（T4） | `mocks/vision.ts`：按图片哈希从 `features.json` 的原子取值里挑 | `lib/vision`，模型为 `models.vision`，JSON 约束方式取 `VISION_JSON_MODE` |
| 写作器 `createReadingWriter`（T5） | `mocks/writer.ts` | `lib/reading`，模型为 `models.text` |

没设 `MODEL_MODE` 时：三个 live 变量齐了就是 `live`，否则是 `mock`。live 缺变量时启动失败，提示只列变量名。

### 环境变量

| 变量 | 缺省 | 含义 |
|---|---|---|
| `LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL` | - | 文本模型。基础地址带不带 `/v1` 都行 |
| `VISION_BASE_URL`、`VISION_API_KEY`、`VISION_MODEL` | 取 `LLM_*` | 看图模型（`deepseek-v4-pro` 不能看图，别配） |
| `VISION_JSON_MODE` | `schema` | 图像输入时约束 JSON 的方式：`schema`、`object`、`prompt` |
| `LLM_REASONING`、`VISION_REASONING` | `default`、`none` | 推理开关；`none` 请求带 `reasoning_effort: "none"` |
| `LLM_REASONING_BUDGET`、`VISION_REASONING_BUDGET` | 2048 | 推理 token 预算，加在可见输出上限之外 |
| `LLM_TIMEOUT_MS` | 60000 | 非流式整体超时（流式整体超时是它的两倍） |
| `LLM_STREAM_FIRST_BYTE_MS`、`LLM_STREAM_IDLE_MS` | 30000 | 流式首字节、相邻两块之间的最长等待 |
| `MODEL_RECORD_DIR` | - | live 时把每次成功的响应录下来（只存模型输出，不存请求） |
| `MODEL_REPLAY_DIR` | - | replay 的录制目录 |
| `DATABASE_PATH` | `.data/maoxiang.db` | SQLite 文件路径；`:memory:` 是内存库（测试用） |
| `RETENTION_DAYS` | 180 | 结果保留天数（1 到 365）；过期记录取不到，后台每小时清理一次（`HOUSEKEEPING_INTERVAL_MS`） |
| `RATE_DAILY_CREATE`、`RATE_DAILY_PHOTO`、`RATE_DAILY_READING` | 30、30、20 | 每个请求方每天（Asia/Shanghai 日历日）各类请求的上限，0 为不限 |
| `MAX_CONCURRENT_PHOTOS`、`MAX_CONCURRENT_READINGS` | 4、8 | 照片、解读的全局并发上限，0 为不限 |
| `DAILY_TOKEN_BUDGET` | 2000000 | 每日模型 token 预算，0 为不限；用尽后解读走规则版、照片质检失败即关闭，次日零点恢复 |
| `SAFETY_EXTRA_WORDS` | - | 追加的拦截词，逗号分隔 |
| `CLIENT_KEY_SALT` | `maoxiang` | 请求方标识的盐 |
| `TRUSTED_PROXY_HOPS` | 1 | 前面有几层会追加 `X-Forwarded-For` 的代理；限流取从右数第几项地址。0 表示不信任代理头，所有请求共用一个计数 |
| `LOG_LEVEL` | `info` | `debug` 时多输出调试日志 |
| `AUTH_METHODS`、`AUTH_SECRET`、`AUTH_SESSION_DAYS`、`SMS_PROVIDER`、`SMS_FAKE_ECHO`、`SMS_FAKE_OUTBOX`、`SITE_URL` | 见 [auth.md](auth.md) | 账号（手机号验证码登录）与假短信 |

## 存储、限流与预算

- 库里有三类业务表：结果记录（盘面、特征、古籍命中、解读、删除令牌**哈希**）、每日请求计数、每日模型用量；没有生日、照片、IP 原文，表结构由测试扫描列名。另有账号表（登录用的手机号与会话，见 [auth.md](auth.md)），它们的列名规则单独一份。删除用 `secure_delete`，不在文件里留残片。
- 请求方标识是「盐加代理头地址」的 SHA-256 前 16 位，只用于计数，不进日志。地址取 `X-Forwarded-For` **从右往左数** `TRUSTED_PROXY_HOPS` 项（默认最右一项，即最近一层代理追加的），不取最左一项：最左是客户端自己写的，换着写就能换出新的计数桶。链比跳数短时退回最左一项；没有该头时用 `X-Real-IP`。实现在 `lib/platform/client-address.ts`，分享卡出图的限流用同一套。没有代理、客户端直连时这个头完全由客户端写，限流只能防误用，防不了对抗。
- 日限被拒：429，`Retry-After` 是到上海次日零点的秒数；并发限被拒：429，建议 5 秒后重试。两道闸都先查、都过了才记一次：被日限拒绝的请求不占并发名额，被并发限拒绝的请求也不烧日配额；已完成记录的重放不占名额。
- 预算按 `usage.total_tokens` 累计（中转站不给时按字数估）。适配器内部的重试不逐次计入，所以预算是略偏低的估计，留足余量即可。只在 live 模式计量。
- 文件库开 WAL 加 `synchronous = NORMAL`：提交不逐次 fsync，写入快得多；进程崩溃不丢数据，整机断电最多丢最近几次提交（结果可重新生成，计数只是限流依据）。**删除不受影响**：`delete` 与 `purgeExpired` 经 `withDurableWrites` 临时升到 `FULL`，落盘后才返回，用户删了就不会因断电又冒出来。该设置不能在事务里改，所以只在事务外用。
- 迁移在 `lib/platform/sqlite.ts` 的 `MIGRATIONS` 数组里追加，版本号递增，不要改已发布的版本。
- 单进程部署假设：并发计数与解读锁在内存里；多进程要换成库里的租约，目前不需要。

## 录制与回放

```
# 用演示数据在 live 模式录一遍（输入要用 fixtures 里的演示数据，录好的文件才适合提交）
MODEL_MODE=live MODEL_RECORD_DIR=fixtures/recordings npm run dev
# CI 回放
MODEL_MODE=replay MODEL_REPLAY_DIR=fixtures/recordings npm test
```

录制文件名是 `<purpose>.<请求哈希>.json`，只含模型输出。提示词或输入一变，哈希就变，回放会报「没有这次调用的录制」并提示重新录制。图片只取哈希参与键。

## 脚本化假模型

`createScriptedModel({ handler })`（`lib/platform/model/scripted.ts`）按请求返回文本或 `ModelError`，流式时切块；T4、T5 的单元测试可以直接用，不必各写一份。`MODEL_MODE=mock` 时模型就是它的默认版本。

## 故障矩阵（编排层的保证）

| 故障 | 结果 |
|---|---|
| 写作器抛异常、什么都没发就结束、发了不认识的事件 | `degraded{model_error}` 加兜底规则版 `reading`，200 |
| 写作器抛模型超时 | `degraded{timeout}` 加规则版 |
| 写作器给的 `reading` 不通过 schema 或引文不变式，或规则版与 `degraded` 对不上 | `degraded{critic}` 加规则版（不信它） |
| 写作器自己降级（`degraded` 加规则版） | 原样采用 |
| 流到一半出错 | 已发的 `delta` 之后跟 `degraded`，客户端按契约丢弃 `delta` |
| 每日预算用尽 | 不调写作器的模型（`rulesOnly: "budget"`），`degraded{budget}` 加规则版；照片质检失败即关闭（`check_unavailable`），不调看图 |
| 看图抛异常、返回不合契约 | 200，`status: "rejected"`、`reasons: ["check_unavailable"]`，仍可手选 |
| 看图给出词表外取值 | 丢弃该项，`status` 降为 `partial` |
| 客户端断开 | 写作器与模型调用收到取消信号，锁与名额释放，记录保持草稿，可重新生成 |
| 同一条记录并发生成 | 后来者 409 `conflict`；锁 3 分钟后视为陈旧 |
| 准入被拒（限流） | 429 加 `Retry-After` |
| 排盘引擎抛异常 | 500 `internal`（确定性代码的缺陷，不是外部故障），不泄露细节 |

## 请求体上限、超时与响应头

- JSON 请求体上限 64 KB（`lib/platform/http.ts` 的 `readBodyCapped`），超限回 400 `invalid_input`。照片上限 2 MB 加 64 KB 的表单开销，分块传输（没有 `Content-Length`）也不会整段读进内存，仍回 413 `photo_too_large`。
- 浏览器端 JSON 类请求等响应头最多 30 秒，超时提示「请求超时」；照片识别与解读流不设限（它们本来就慢）。
- 解读流：客户端流结束、事件校验失败或不再迭代时，会取消响应体，服务端随即中止模型调用（省模型费用）。
- 分享卡路由取数出意外时回中文纯文本 500 并记日志，不漏出 Next 默认的英文页。
- `next.config.ts`：`htmlLimitedBots: /.*/` 让所有请求（包括微信、QQ、飞书、钉钉、微博的爬虫）都在 `<head>` 里拿到 `og:title`、`og:image`，否则 Next 默认只对名单里的爬虫阻塞出 head，其余 UA 的元数据被流式推迟到 `<body>`，分享预览读不到。元数据只读本地文案，阻塞开销几乎为零。`/fonts/*` 的标题字体文件名不带哈希，缓存 1 天并允许后台更新 7 天。`Permissions-Policy` 只关掉地理位置、麦克风、支付、USB（相机不在其列）。
- 分享卡出图用 `renderAsync`，不堵事件循环（同步 `render()` 每张约 100 到 150 毫秒）；输出的 PNG 字节与同步版一致。

## mock 看图的测试钩子

图片开头 128 字节里含 ASCII `MOCK-REJECT:<原因码>`（原因码须在 `PHOTO_REASONS` 里）时，mock 看图返回对应原因的 `rejected`。测试里用 `fakeJpeg("MOCK-REJECT:blurry")`（`tests/helpers/api.ts`）造图。

## 验收与冒烟

```
npm run acceptance            # 不连真模型：整条链路（猫三种生日模式、狗桩）、故障矩阵、真实模块配假模型的故障矩阵、性能（创建 p95 < 300 ms），报告写到 .data/acceptance-report.md
npm run acceptance -- --live  # 再对真实模型做冒烟，并用真实看图、古籍匹配、写作器把整条链路走一遍（读 .env.local）
npm run smoke:model           # 只做真模型冒烟：文本、JSON、流式、合成图看图；不打印密钥与回复
```

任何一项不过退出码为 1。「真实模块」一组用 `lib/vision`、`lib/lore`、`lib/reading` 的真实实现，只把模型换成脚本化假模型，覆盖写作模型 500、超时、限流、空回复、乱写自编引文，以及看图模型异常、看图判成别的动物。`--live` 的整条链路用代码合成的纯色小图当照片（不是真猫），真实看图应当以 `not_target` 拒收，随后手选特征、真实解读。

## 测试

- `tests/model-adapter.test.ts`：适配器对本地假服务（`tests/helpers/fake-llm.ts`）的行为：正常、5xx、429、401/404、超时、取消、空内容与推理预算翻倍、非法 JSON、流中断、首字节与空闲超时、日志脱敏。
- `tests/pipeline.test.ts`：狗桩与猫的整条链路、输入校验、错误码、隐私。
- `tests/platform-real-modules.test.ts`：live 模式装配真实的看图、古籍匹配、写作模块，配假模型把链路跑通；写作模型乱写时降级；看图模型不可用；mock 模式的模块选择。
- `tests/pipeline-faults.test.ts`：上表的故障矩阵、限流、并发、取消、陈旧锁。
- `tests/store.test.ts`：内存与 SQLite 两种存储的同一份行为约定；迁移可重复、失败回滚；表结构不含照片与生日。
- `tests/platform-limits.test.ts`、`tests/platform-runtime.test.ts`：限额、并发、预算、分日、落库后重启仍在、留存清理、启动钩子。
