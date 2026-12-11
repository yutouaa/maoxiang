# 中转站模型能力实测（T4-1）

> 2026-12-10，中转站 `api.apikey.fan`（OpenAI 兼容，基础地址不带 `/v1`）。三个模型：`deepseek-flash`、`deepseek-flash-economy`、`deepseek-v4-pro`（`/v1/models` 复核）。
> 脚本：`scripts/vision/probe-capabilities.mjs`；原始结果：`docs/data/vision-capabilities-2026-12-10.json`。
> 本文件是 T4-1 的首版探测；T4-2 用更大样本复测并补价格折算，结论写进 `docs/vision-model-selection.md`。
> 文中没有任何密钥；探测脚本也不会输出密钥。

## 1. 结论

| 问题 | 结论 |
|---|---|
| 谁能看图 | `deepseek-flash`、`deepseek-flash-economy` 能；**`deepseek-v4-pro` 不能**。 |
| 怎么判断「能看图」 | 用答案已知的图验证（左红右蓝的合成图，问左右半边各是什么颜色）。只看「请求成功、返回了合法 JSON」会误判：v4-pro 对图像请求照样返回格式正确的 JSON，但内容是编的。 |
| 推理能不能关 | **能。** 请求体加 `reasoning_effort: "none"` 或 `thinking: {"type":"disabled"}`，两种写法在三个模型上都有效，推理 token 为 0。 |
| 关了有多快 | 看图单次中位约 2.5 秒（`deepseek-flash`）；默认推理时 4.4 到 5.5 秒，推理 token 约 200。 |
| JSON 怎么约束 | `json_object`、`json_schema`、纯提示词三种对图像输入都可用，`json_schema` **真的被执行**。首选 `schema`，`object` 次之；解析端要容忍围栏与多余键。 |
| 流式 | 不被缓冲，事件均匀到达；流内带 `usage`。 |
| 模型名不存在 | HTTP 404，响应体 `Model "…" is not supported by any configured account in this group`。 |
| 预算 | 默认推理下 `max_tokens` 给 60 会返回空内容（推理 token 把预算吃光）。关推理后 1500 足够。 |

## 2. 推理开关（用真猫图，`json_object`，`max_tokens` 4000，每种写法重复 3 次）

格式：推理 token 中位数 / 中位耗时（毫秒）。成功率都是 100%。

| 写法 | deepseek-flash | deepseek-flash-economy | deepseek-v4-pro |
|---|---|---|---|
| 不加（默认） | 184 / 4405 | 214 / 5490 | 678 / 12584 |
| `reasoning_effort: "none"` | **0 / 2839** | **0 / 2816** | **0 / 3233** |
| `thinking: {type: "disabled"}` | **0 / 2544** | **0 / 2366** | **0 / 3378** |
| `reasoning_effort: "minimal"` | 592 / 6035 | 416 / 8260 | 0 / 4839 |
| `reasoning_effort: "low"` | 276 / 4932 | 725 / 9817 | 87 / 6747 |
| `chat_template_kwargs: {thinking: false}` | 260 / 4558 | 240 / 8512 | 402 / 9105 |
| `enable_thinking: false` | 350 / 5454 | 261 / 5898 | 371 / 7851 |

- 只有 `none` 与 `disabled` 稳定把推理清零；`minimal`、`low` 在 flash 系列上反而更慢更费 token，不要用。
- 推理 token 计入 `max_tokens`：默认推理、预算 60 时三个模型都返回空内容（flash：`finish_reason=length`；economy 与 v4-pro 是 `stop`，内容同样为空）。适配器必须把「内容为空」当失败并记录推理 token。
- 推理型模型的响应里还带 `reasoning_content` 字段，只在服务端内部看，别转给前端。
- 已落实：T1 的适配器（PR #3）有 `reasoning: "none" | "default"`，看图默认 `none`，环境变量 `VISION_REASONING`。

## 3. 看图验证

| 模型 | 默认设置 | 关闭推理 | 结论 |
|---|---|---|---|
| deepseek-flash | 答对（左红右蓝），2.0 s | 答对，1.8 s | 能看图 |
| deepseek-flash-economy | 答对，2.3 s | 答对，1.4 s | 能看图 |
| deepseek-v4-pro | 内容为空（4000 个推理 token 全花光，51.6 s） | 答成 `{"左":"白色","右":"黑色"}`，1.5 s | **不能看图** |

补充对照（8 张真图，问「最主要的动物是什么」，关闭推理）：`deepseek-flash` 8/8（4 猫 4 狗，其中一张答「阿富汗猎犬」，是对的），`deepseek-v4-pro` 答「斑马」「熊猫」「抱歉，我无法查看图片」，1/8 且是蒙的。
**不要把 `deepseek-v4-pro` 配成 `VISION_MODEL`。** 它仍可用于文本任务（解读、归一），但推理开着很慢（默认 12.6 s 中位）。

## 4. JSON 方式（对图像输入；5 张真猫图，关闭推理，`maxTokens` 1500）

| 方式 | 模型 | 严格 JSON 解析 | 取值全在枚举内 | 围栏 | 多余键 | 中位耗时 |
|---|---|---|---|---|---|---|
| 纯提示词 | flash | 5/5 | 5/5 | 0 | 0 | 2.5 s |
| `json_object` | flash | 5/5 | 5/5 | 0 | 0 | 2.4 s |
| `json_schema`（strict） | flash | 5/5 | 5/5 | 0 | 0 | 2.6 s |
| 纯提示词 | economy | 5/5 | 5/5 | 0 | 0 | 2.3 s |
| `json_object` | economy | 5/5 | 5/5 | 0 | 0 | 2.4 s |
| `json_schema`（strict） | economy | 5/5 | 5/5 | 0 | 0 | 2.8 s |

- 小样本，只能说三种方式在这个任务上都稳。更大样本里见过两个毛病：纯提示词偶尔包一层 ` ```json ` 围栏（早先一轮 3 张图里 1 张）；`json_object` 偶尔多出一个 `"type": "json_object"` 键（把 `response_format` 的内容回显了）。170 张图的质检评测和 400 次抽取评测里这两个毛病都是 0，说明概率很低，但解析端仍要处理：去围栏、过滤未知键。
- **`json_schema` 是否真被执行**：用「枚举只在 schema 里、取值是甲乙丙、提示里只说用中文说出毛色」的检验：三个模型里能看图的两个都输出了枚举里的「甲」，说明 schema 要么被约束解码执行，要么被中转站转写进了提示；对本项目都够用。与已知的「通义千问 VL 图像输入时 Schema 不生效」不同，这里生效。
- 因此 `VISION_JSON_MODE` 暂定 `schema`；T4-2 在更大样本上复核后写死。校验仍用 zod（越界值丢弃并记录），不依赖服务端约束。

## 5. 流式

| 模型 | 首个内容 token | 总时长 | 事件数 | 到达跨度占总时长 | 缓冲 | 流内 usage |
|---|---|---|---|---|---|---|
| deepseek-flash | 2.2 s | 3.4 s | 51 | 0.26 | 否 | 有 |
| deepseek-flash-economy | 2.4 s | 4.5 s | 54 | 0.46 | 否 | 有 |

判据：约 190 字的输出，事件到达时间跨度占总时长不到 15% 且事件多于 8 个才算被缓冲。看图模型的首 token 前有约 2 秒的图像处理延迟，不是缓冲。

## 6. 给调用方的建议（适配器与 T4 各自要做的）

适配器（T1，已落实的打勾）：
- [x] 支持 `reasoning: none`，看图默认关推理。
- [x] JSON 解析容忍围栏与前后说明文字。
- [x] 404 → `not_found`，429 可重试，内容为空 → `empty_content` 并带推理 token。
- 看图请求的 `maxOutputTokens` 给 1500 足够；开推理时至少 4000。
- 日志只记状态码、耗时、token 用量；不记图片、不记密钥、不记 `reasoning_content`。

T4（本线程）：
- 抽取与质检的结果一律过 zod：未知键丢弃，枚举外的值丢弃并记录，不靠服务端约束兜底。
- 能力探测脚本以后换模型或换中转站时重跑一遍：`node scripts/vision/probe-capabilities.mjs --models <名称,名称>`。

## 7. 怎么复现

```
cp <项目文件夹>/secrets/maoxiang.env .env.local     # 仓库根；已被 .gitignore 忽略
node scripts/fetch-vision-set.mjs --roles A --limit 5   # 先有几张真图（没有图时脚本退回合成图，只能验证「能不能看图」）
node scripts/vision/probe-capabilities.mjs --models deepseek-flash,deepseek-flash-economy,deepseek-v4-pro --images 5 --repeats 3
```

结果写到 `.cache/vision-eval/capabilities/`（不进 git）。开发容器里 Node 的 `fetch` 默认不读 `HTTPS_PROXY`，脚本会自动带上 `NODE_USE_ENV_PROXY=1` 重新拉起自己；Windows 本机没有代理时什么也不做。
