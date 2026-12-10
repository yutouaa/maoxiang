# 解读与引文规则（T5）

本页随 T5 的各个 PR 逐节补全。当前已有：第 1 节古籍加载与展示规则。

## 1. 古籍加载与展示规则（T5-1）

代码在 `lib/lore/`，数据在 `species/<物种>/lore/`。**数据文件一个字都不改**：`quote` 只读，加载后的条目是深度冻结的对象，没有任何代码路径会改写它。

### 1.1 加载

- `loadLore(species)` 读 `species/<species>/lore/` 下所有 `03-条目-*.json`（按文件名排序），用同目录的 `schema.json` 以 ajv 校验，按所在目录补 `species`，结果在进程内缓存。
- 目录不存在表示该物种暂时没有古籍，返回空索引，解读退化成只有推演。目录存在但缺 `schema.json`、JSON 损坏、条目不合 schema，一律整体失败（`LoreLoadError`，中文信息，逐条列出），不会悄悄丢条目。
- 除 schema 之外还检查：`quote` 非空；编号唯一；`related_ids` 指向存在的条目；`char_end - char_start` 等于 `quote` 字数；有 `04-特征词表.json` 时，每个条件的特征与取值都在词表里。
- `species` 编号只允许小写字母、数字、下划线、连字符，防路径穿越。
- 物种字面量不进 `lib/`：书名、门类、来源层级等枚举全部由各物种自己的 `schema.json` 约束。

### 1.2 展示集（用户已定的规则）

加载后只有**可展示集**进入索引，下面三类被过滤：

| 原因 | 条件 | 备注 |
|---|---|---|
| `site_hidden` | `site_hidden` 为真 | 例如需要伤害猫才能验证的验法 |
| `polarity_negative` | `polarity` 为「贬」 | 站内不展示贬义条文，数据保留 |
| `polarity_undecided` | `polarity` 为「无法判定」 | 默认不展示；环境变量 `LORE_SHOW_UNDECIDED=1` 放开 |

被过滤的条目不进 `entries`、`byId`、`byFeatureValue`、`byFeature` 任何一个索引，也不出现在统计报告里（报告只含条数）。过滤只发生在加载层，数据文件保留全部 136 条。

按当前数据：猫苑 109 条（可展示 83）、猫乘 27 条（可展示 20），共 136 条，可展示 103 条，过滤 33 条（隐藏 7、贬 26，无重叠，没有「无法判定」）。

### 1.3 索引与统计

- `LoreIndex`：`entries`（可展示集，保持文件顺序）、`byId`、`byFeatureValue`（键用 `featureValueKey(feature, value)`，取值是词表原写法，复合取值在 T5-2 拆成原子取值）、`byFeature`、`books`。
- `LoreReport`：条数、被过滤的条数与原因、按书／来源层级／`polarity` 的分布（各列「全部」与「可展示」）。`npx tsx scripts/lore-report.ts [物种]` 打印，同时核对校验和。
- `verifyLoreChecksums(dir)`：按 `SHA256SUMS` 逐字节核对数据文件，测试用它守住「数据一个字没改」。

### 1.4 已知情况（供 T2 与评审参考）

- 有 1 条可展示条目的 `source_layer` 是「无法判定」（`maoyuan-zhonglei-009`）。引文展开时应显示「来源层级未判定」，不要写成别的层级。
- 数据文件是 CRLF 换行，目录里的 `.gitattributes` 设了 `-text`，不要让编辑器或 Git 转换。
