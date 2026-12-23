# 架构与协作约定

## 数据流

```
输入（生日模式、性别、猫名、照片）
 ├─ 排盘 ───────────────→ ChartJSON（纯函数，无模型）
 └─ 照片 → 预处理 → 质检与自检 → 特征抽取 → FeaturesJSON（固定枚举，用户可改）
                                      ↓
          古籍匹配（特征 → 条文 id） → LoreHit[]（只含可展示的条文）
                                      ↓
   解读（盘面 + 特征 + 命中条文 → 模型措辞，引文写占位符 〔引:id〕）
                                      ↓
   后置校验（名词、引文、红线）── 不通过 → 重试一次 → 退回规则条文
                                      ↓
                          落库 + 分享卡（照片在浏览器里合成）
```

每个 JSON 都带 `species` 与 `schemaVersion`。模型不可用时，盘面和条文照常输出。

## 目录与归属

```
app/[species]/**   页面（T2）            app/api/**    编排路由（T1）
lib/contracts      契约（T1）            lib/species   物种注册表（T1）
lib/platform       落库、限流、日志、配置、模型适配器（T1）
lib/chart（T3）  lib/vision（T4）  lib/lore 与 lib/reading（T5）  lib/card 与 components/share（T6）
components/        公共组件（T2）
species/<id>/      各物种数据与配置，各线程只改自己那一块（见下表）
fixtures/  scripts/  docs/  tests/  e2e/  .env.example
```

`species/<id>/` 内部：

| 文件或目录 | 内容 | 线程 |
|---|---|---|
| `pack.json` | 名称、称谓、寿命区间、年龄阶段 | T1 |
| `copy.json` | 页面文案、示例、称呼 | T2 |
| `features.json` | 特征词表（取值、别名、`photo_observable`） | T5 |
| `lore/` | 古籍条目 JSON 与来源记录 | T5 |
| `rules/` | 十神的物种语义、流年流月短语、冲合提示语 | T5 |
| `vision.json` | 目标物种检测类别、质检提示词、可抽取特征子集 | T4 |
| `prompts/` | 系统提示、分节模板、校验词表 | T5 |
| `card.json`、`assets/` | 分享卡主题、剪影、印章文案 | T6 |
| `care.json` | 相处小建议：人工短库，`lib/care` 按盘面与面相挑，不调模型；没有这个文件就没有这一块 | T5 |

业务代码只通过 `getSpeciesPack(species)` 取这些数据。

## 分支、PR 与合并

- 分支名 `claude/<线程>-<任务ID>`（线程会话的实际分支名以平台分配为准）；每个任务一个 PR，目标不超过约 600 行有效改动（数据、快照、锁文件不算）。
- PR 描述必须写三段：验收结果、没做的事项、对其他线程的影响（见 PR 模板）。
- 契约变更走带 `contract` 标签的 PR，只由 T1 合并。
- 合并顺序：契约 → 排盘 → 卡片模板 → 古籍匹配 → 照片 → 解读 → 前端 → 集成。
- CI（Ubuntu 与 Windows 两个作业）：lint、typecheck、vitest、build、密钥扫描、许可扫描、外域静态检测、e2e。
- 依赖安全：`.github/dependabot.yml` 每周开更新 PR；`audit` 工作流（依赖文件变动与每周一）跑 `npm run check:audit`，详见 `docs/platform.md`。

## 依赖与版本

- Node 固定 22（`engines`、`.nvmrc`）；`.npmrc` 开启 `save-exact` 与 `engine-strict`。
- 依赖由 T1 一次装全并锁版本。含原生模块或 wasm 的包（`sharp`、`@resvg/resvg-js`）在 `next.config.ts` 里列为 `serverExternalPackages`。
- 落库用 Node 内置的 `node:sqlite`（无原生依赖，Windows 上不需要编译工具），T1-4 定型。
