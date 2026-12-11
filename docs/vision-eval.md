# 照片面相评测台（T4）

> 状态：T4-1 首版 2026-12-10；T4-2、T4-3 补充 2026-12-11。覆盖：测试集清单与下载、评测运行器、质检与抽取的首轮数据、正式质检（`lib/vision`）的实测。
> 一致性与准确率的正式结论（C3b）在 T4-6 写进本文件；模型对比在 `docs/vision-model-selection.md`（T4-2）；能力探测在 `docs/model-capabilities.md`。

## 1. 先看结论

- **真猫图可用。** `deepseek-flash` 与 `deepseek-flash-economy` 对 Open Images 的真实猫照片都能给出合理的固定枚举特征；`deepseek-v4-pro` 看不了图（见能力文档）。
- **关掉推理后单次约 2.5 秒**（p50），质检与抽取各一次，合计 p95 在 10 秒验收线内有余量。
- **质检首轮（草稿提示词，`deepseek-flash`，170 张）**：反例拒绝率 97%（B 到 F 组 70 张里放过 2 张），正例误拒 0%（宽口径，见 §4）。
- **抽取首轮**：A 组 40 张图 × 5 次，各特征自一致率 95% 到 99%。**这个数字只说明模型在温度 0 下输出稳定，不说明准确**；准确率需要参照标签，目前没有（见 §3）。
- **目测抽查**：我（Claude）看了 12 张图对照输出，毛色 11 张合理，眼色 1 张可疑。这只是抽查，不是准确率，更不能代替你的人工抽检。
- **测试集缺一块**：花色正例的主来源（Wikimedia Commons）与 Oxford-IIIT Pet 所在主机仍被拒，所以 A 组没有毛色参照标签，G 组（侧脸、背影）也还没建。需要放行的主机见 §6。

## 2. 测试集

清单：`fixtures/vision/manifest.jsonl`，一行一张图。图片只下到 `.cache/vision-set/images/`（已被 `.gitignore` 忽略），**不进仓库、不再分发、不用来训练**，只用来比较模型和调提示词。

| 组 | 张数 | 用途 | 来源与选法 |
|---|---|---|---|
| A 单只猫 | 100 | 抽取一致性、质检正例 | Open Images 验证集与测试集；猫框恰好 1 个，占画面 ≥ 40%，不是群体框、不是插画，画面里没有人相关框和狗 |
| B 非猫 | 20 | 质检拒绝 | 同上，单只狗，占画面 ≥ 40%，无猫、无人相关框 |
| C 多只猫 | 15 | 质检拒绝 | ≥ 2 个猫框，每个 ≥ 8%，无人相关框 |
| D 猫加人脸 | 10 | 质检拒绝（可选检测裁剪的素材） | 有猫框（≥ 15%）且有「Human face」框（≥ 0.4%）；只带手或头发的不收（见下） |
| E 猫太小 | 10 | 质检拒绝 | 单个猫框，占画面 < 8%，无人相关框 |
| F 糊 | 15 | 质检拒绝 | 由 A 组前 15 张缩到 96 px 再放大合成，标 `synthetic`，不和真图混着算 |
| G 侧脸、背影 | 0 | 质检的侧脸规则 | **未建**：需要 Oxford-IIIT Pet，主机被拒 |

- 每行字段：`id、source、split、url、original_url、landing_url、author、license、role、native_label、labels、label_by、synthetic、sha256`；F 组另有 `derive` 配方。170 行的许可全是 CC BY 2.0（Open Images 的图片逐张 CC BY 2.0，作者与原链接都在清单里）。
- 清单是确定性的：`node scripts/vision/build-manifest.mjs`（同样的标注 CSV 与种子得到同样的清单）。标注 CSV 约 170 MB，用 `--download-csv` 下到缓存，不进 git。
- `sha256` 是首次下载时锁定的（`--lock`）。合成图的字节取决于 sharp 版本，不锁。
- 下载：`node scripts/fetch-vision-set.mjs`（可 `--roles A,B`、`--limit 5`、`--concurrency`、`--delay`）；断点续传、校验 sha256、被拒的主机只报主机名。F 组需要 `sharp`（T1 骨架已装；没装就跳过并提示）。

**D 组踩过的坑。** 第一版用「任意人相关框」（Person、Man、Woman 等）选 D 组，结果 10 张里有 4 张人只露出一只手或一缕头发，模型答「没有人脸」其实是对的。改为必须有 Human face 框后，D 组只剩 15 张可选（验证集 3、测试集 12），取了 10 张。

## 3. 参照标签：现在没有

- 调研文档的做法是「数据集标签 → 映射表 → 两个不同模型再标一遍 → 不一致的进待确认 → 人工抽检」。目前卡在两处：
  1. 花色正例的数据集标签（Commons 分类、Oxford 品种）所在主机被拒；Open Images 只有框，没有毛色。
  2. 中转站上能看图的只有 `deepseek-flash` 与 `deepseek-flash-economy`，同一家族，互相标注不算独立；「被测模型不能同时当标注模型」也就无处落实。
- 所以 A 组的 `labels` 目前全是 `null`，`label_by` 是 `none`。报告里只能报**自一致率**和**模型之间的一致率**，不能叫准确率。
- `fixtures/vision/coat-map.json` 是英文毛色词到项目词表取值的映射**草稿**，等你过一眼（16 行，其中 5 行标了 `review: true`，最需要懂行的人看；最没把握的是「蓝灰 → 紫」）。
- 如果你愿意抽检，T4-6 会把需要确认的图排成联系表（缩略图加候选标签），20 到 30 分钟；不做也不阻塞开发。

## 4. 评测运行器

```
node scripts/vision/run-eval.mjs --models deepseek-flash --task inspect              # 质检，A 到 F 组
node scripts/vision/run-eval.mjs --models deepseek-flash --task extract --roles A --limit 40 --repeats 5
node scripts/vision/run-eval.mjs --models deepseek-flash,deepseek-flash-economy --task both --limit 10
```

- 选项：`--json-mode prompt|object|schema`（默认 object）、`--reasoning none|disabled|low|default`（默认 none）、`--max-tokens`、`--concurrency`、`--tag`。
- 逐次调用记录与汇总写到 `.cache/vision-eval/runs/`（不进 git）；记录里只有清单 id、解析后的输出、延迟与用量，没有图片内容，也没有 Key。
- 汇总含：成功率、JSON 合法率、围栏率、多余键率、延迟 p50/p95/max、平均 token；质检按组报接受与拒绝及原因分布；抽取报每个特征的自一致率、取值分布，两个模型时再报逐特征的互相一致率；清单有参照标签时再报与标签的一致率。
- 质检的验收口径：A 组为正例（误拒），B 到 F（以及将来的 G）为反例（拒绝率）。「严口径」把 `not_frontal` 也算拒绝原因，「宽口径」不算；侧脸怎么处理由 T4-3 的规则定，这里两种都报。
- 质检与抽取的提示词、词表在 `fixtures/vision/probe-vocab.json` 与 `scripts/vision/lib/tasks.mjs`，**都是草稿**：词表用现代说法近似古籍写法，只为测模型；正式词表由 T4-4 在 T5-2 拆出原子取值后写进 `species/cat/vision.json`。
- 现在的调用器 `scripts/vision/lib/chat.mjs` 是 T1-3 的 `ModelAdapter` 落地前的临时替身，形状与适配器一致；适配器合并后评测脚本改走适配器，这个文件删除。

## 5. 首轮数据（2026-12-10）

设置：`deepseek-flash`，`json_object`，关闭推理（`reasoning_effort: "none"`），温度 0，`max_tokens` 1500，并发 3 到 4。原始汇总在 `docs/data/`。

### 5.1 质检（草稿提示词，170 张）

| 组 | 张数 | 宽口径接受 | 严口径接受 | 拒绝原因（宽口径之外另有 not_frontal） |
|---|---|---|---|---|
| A 单只猫（正例） | 100 | 100% | 72% | 28 张被判非正脸 |
| B 非猫（狗） | 20 | 0% | 0% | not_target 20 |
| C 多只猫 | 15 | 7%（1 张） | 0% | multiple_subjects 14 |
| D 猫加人脸 | 10 | 0% | 0% | person_in_frame 10 |
| E 猫太小 | 10 | 0% | 0% | too_small 9，另 1 张判为非猫 |
| F 糊（合成） | 15 | 7%（1 张） | 7% | blurry 14 |

- 反例（B 到 F，70 张）宽口径拒绝率 97%，正例（A，100 张）宽口径误拒 0%，都过验收线（≥ 90%、≤ 10%）；严口径误拒 28%，所以**非正脸要不要拒绝是 T4-3 必须定的规则**：我的建议是只在抽取时降低相关特征的置信度，不拒绝。
- 放过的两张：C 组一张（只数答了 1），F 组一张（96 px 放大后模型仍说清晰）。
- 请求成功率 100%，JSON 合法率 100%，围栏率 0%，多余键率 0%；延迟 p50 2.5 s、p95 3.8 s、max 8.9 s；平均每次 796 个输入 token、39 个输出 token、0 个推理 token。
- 草稿提示词第一版把「是不是猫」问成布尔，两张白色长毛狗（一张带绘画滤镜，一张是旋转了 90 度的萨摩耶）被放过；改成「主体」枚举（猫、狗、其他动物、非动物、没有主体）后 B 组 20/20 被拒。**换物种时枚举从物种包取，不改代码。**
- 样本说明：B 到 F 各组只有 10 到 20 张（刚好是调研文档的最低目标），单组的百分比误差很大，只能当方向；D 组受 Open Images 人脸框数量限制，可选的只有 15 张。

### 5.2 抽取（草稿词表，A 组 40 张 × 5 次）

| 特征 | `deepseek-flash` 自一致率 | `deepseek-flash-economy` 自一致率 | 两模型互相一致 |
|---|---|---|---|
| 毛色 | 98% | 100% | 100% |
| 眼色 | 98% | 99% | 98% |
| 头面形 | 98% | 96% | 88% |
| 尾 | 99% | 99% | 98% |
| 额纹 | 97% | 96% | 93% |
| 四蹄色 | 95% | 94% | 88% |

- 两个模型各 200 次调用，成功率、JSON 合法率都是 100%，没有越界值；`deepseek-flash` 延迟 p50 2.5 s、p95 3.7 s，`deepseek-flash-economy` p50 2.5 s、p95 5.2 s、max 10.5 s（长尾更重）。每次 1133 个输入 token、约 36 个输出 token。
- **自一致率高是温度 0 的结果**，反映的是确定性，不是准确性。互相一致率更能说明问题，但两个模型同属一个家族，也不是独立证据。
- 分布上要注意三点：眼色里「绿」「蓝」占了大多数，**而古籍词表里没有绿眼、蓝眼**，这些特征不会命中条文；「额纹」的「有纹」几乎对所有虎斑猫成立（额头 M 纹），与古籍里的具体额纹（一团黑、圆星、拦截纹）对不上，T4-4 要把取值改成与古籍条件对得上的写法；四蹄色在大半数图里是「不可见」，是照片本身的限制。
- **目测抽查（Claude，12 张，非准确率）**：毛色 11 张合理（其中三色与玳瑁一张拿不准）；眼色 1 张可疑（黑白猫被判「一黄一白」）；闭眼图正确地给了「不可判断」。

## 6. 需要放行的主机（本容器 2026-12-10 实测）

| 主机 | 用途 | 状态 |
|---|---|---|
| `commons.wikimedia.org`、`upload.wikimedia.org` | 花色正例（A 组毛色参照标签的主来源）与逐文件许可 | 被拒 |
| `huggingface.co`（及其下载跳转主机，具体名字放行后才能确认） | Oxford-IIIT Pet：非猫、侧脸与背影（G 组）、毛色单一品种的弱标签 | 被拒 |
| `www.robots.ox.ac.uk` | Oxford-IIIT Pet 官方原站 | 被拒（可不放行，走 Hugging Face 镜像即可） |
| `universe.roboflow.com` | Roboflow 三个小集（补充对照，不放行也不影响主线） | 被拒 |
| `storage.googleapis.com`、`open-images-dataset.s3.amazonaws.com` | Open Images 的标注与图片 | **可连，已在用** |
| `api.apikey.fan` | 中转站 | **可连，已在用** |

## 7. 正式质检的实测（T4-3，2026-12-11）

用真实的 `lib/vision`（`createVisionAdapter`），`deepseek-flash`，`VISION_JSON_MODE=schema`，`VISION_REASONING=none`，170 张清单，命令：

```
NODE_USE_ENV_PROXY=1 npx tsx scripts/vision/eval-inspect.ts --json-mode schema
```

| 指标 | 结果 |
|---|---|
| 负例拒绝（B 20、C 15、D 10、E 10、F 15，共 70） | 70/70 = 100% |
| 拒绝原因正确 | 96% |
| 正例误拒（A 组 100 张） | 8%（5 blurry、2 not_frontal、1 unsafe_content） |
| 质检不可用（check_unavailable） | 0 |
| 耗时 | p50 2.7 秒，p95 4.5 秒，最大 12.4 秒 |

- **口径与草稿相比的变化**：判定全在代码里；问的是「主体」枚举（猫、狗、其他动物、非动物、没有主体），不再问「是不是猫」，白色长毛狗因此不再被放过（B 组 20/20 拒掉）；侧脸不拒，只记 `quality.frontal=false`，背面或看不到脸才拒。
- **清晰度措辞的取舍**：第一版措辞下 A 组误拒 3%，但 F 组（合成模糊）只拒掉 80%；第二版把「像被放大的小图（颗粒感、色块感、边缘发虚）」也算不清晰，F 组 100%，代价是 A 组里 5 张颗粒明显的低清手机照或带动态模糊的照片被拒。这 5 张我看过图，属于画质确实差，不是误判成别的东西。
- **其余 3 张误拒**：2 张猫蜷睡、脸埋住看不到（not_frontal，规则本意），1 张猫叼着鸟（unsafe_content，模型把猎物当成不宜内容）。
- **没测到的**：G 组（侧脸、背影）需要 `huggingface.co`，侧脸规则目前只有单测；F 组是合成模糊，不代表真实对焦失败的全部情形。
- 这是单次运行（温度 0），没有做重复；原始结果在本地 `.cache/`，不入库。

## 8. 下一步

- T4-2、T4-3 已完成：见 `docs/vision-model-selection.md` 与本文 §7。
- T4-4：等 T5-2 的原子取值，替换草稿词表，写 `species/cat/vision.json`，并对比一次调用与两步法。
