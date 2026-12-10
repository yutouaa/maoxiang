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
| `lib/platform/mocks/` | 简化版排盘、古籍匹配、看图、写作器：没有真模块或没有密钥时用。**不写物种字面量**，狗桩物种也能跑通 |
| `lib/platform/fallback-reading.ts` | 兜底解读：只用盘面与条文拼出，写作器出意外时由编排层使用 |
| `lib/platform/safety.ts` | 名字的内容安全 |
| `lib/platform/store.ts`、`guards.ts` | 存储、准入与预算的接口（实现见 T1-4） |

## 模式（`MODEL_MODE`）

| 模式 | 用途 | 需要 |
|---|---|---|
| `mock` | 本地开发、E2E、没有密钥时。看图与写作用假实现，不联网 | 无 |
| `replay` | CI：回放录制的模型响应，不联网 | `MODEL_REPLAY_DIR` |
| `live` | 真实调用中转站 | `LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL` |

没设 `MODEL_MODE` 时：三个 live 变量齐了就是 `live`，否则是 `mock`。live 缺变量时启动失败，提示只列变量名。

### 环境变量

| 变量 | 缺省 | 含义 |
|---|---|---|
| `LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL` | - | 文本模型。基础地址带不带 `/v1` 都行 |
| `VISION_BASE_URL`、`VISION_API_KEY`、`VISION_MODEL` | 取 `LLM_*` | 看图模型（`deepseek-v4-pro` 不能看图，别配） |
| `VISION_JSON_MODE` | `object` | 图像输入时约束 JSON 的方式：`schema`、`object`、`prompt` |
| `LLM_REASONING`、`VISION_REASONING` | `default`、`none` | 推理开关；`none` 请求带 `reasoning_effort: "none"` |
| `LLM_REASONING_BUDGET`、`VISION_REASONING_BUDGET` | 2048 | 推理 token 预算，加在可见输出上限之外 |
| `LLM_TIMEOUT_MS` | 60000 | 非流式整体超时（流式整体超时是它的两倍） |
| `LLM_STREAM_FIRST_BYTE_MS`、`LLM_STREAM_IDLE_MS` | 30000 | 流式首字节、相邻两块之间的最长等待 |
| `MODEL_RECORD_DIR` | - | live 时把每次成功的响应录下来（只存模型输出，不存请求） |
| `MODEL_REPLAY_DIR` | - | replay 的录制目录 |
| `RETENTION_DAYS` | 30 | 结果保留天数 |
| `SAFETY_EXTRA_WORDS` | - | 追加的拦截词，逗号分隔 |
| `CLIENT_KEY_SALT` | `maoxiang` | 请求方标识的盐 |
| `LOG_LEVEL` | `info` | `debug` 时多输出调试日志 |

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

## mock 看图的测试钩子

图片开头 128 字节里含 ASCII `MOCK-REJECT:<原因码>`（原因码须在 `PHOTO_REASONS` 里）时，mock 看图返回对应原因的 `rejected`。测试里用 `fakeJpeg("MOCK-REJECT:blurry")`（`tests/helpers/api.ts`）造图。

## 测试

- `tests/model-adapter.test.ts`：适配器对本地假服务（`tests/helpers/fake-llm.ts`）的行为：正常、5xx、429、401/404、超时、取消、空内容与推理预算翻倍、非法 JSON、流中断、首字节与空闲超时、日志脱敏。
- `tests/pipeline.test.ts`：狗桩与猫的整条链路、输入校验、错误码、隐私。
- `tests/pipeline-faults.test.ts`：上表的故障矩阵、限流、并发、取消、陈旧锁。
