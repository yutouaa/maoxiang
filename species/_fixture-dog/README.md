# 狗桩（测试替身，不是真正的狗物种包）

这个目录证明「加一个物种只补数据和配置，不改主流程」：极小的假数据（2 个特征、2 条假古籍），
CI 用它跑完整条流水线（见 `tests/dog-stub.test.ts`）。

- 目录名以 `_` 开头：生产环境的注册表不加载它；测试里把环境变量 `SPECIES_INCLUDE_FIXTURES=1`（vitest 已默认设置）打开才可见。
- id 是 `fixture-dog`，目录名是 `_` 加 id。
- `lore/` 里的条目是编造的占位文字，书名叫「测试书」，不是真实古籍，也不得出现在任何站内页面。
- `features.json`（特征词表，原子取值）与 `rules/lore-map.json`（古籍写法到原子取值的映射）让真实的古籍匹配器能加载狗桩；两个文件都是最小的一一对应。
- 各线程在自己的 PR 里按各自格式补齐本目录对应的部分（features、rules、prompts、vision、card、copy），保持狗桩测试通过。
- 真正的狗物种包将放在 `species/dog/`；CI 的 `check:species-isolation` 会断言：改 `species/dog/` 的 PR 不得同时改 `lib/`、`app/`、`components/`。
