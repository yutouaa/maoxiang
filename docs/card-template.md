# 分享卡模板（T6-4）

## 它是什么

`renderCard(model, variant)`（`lib/card/render.ts`）把一个 `CardModel` 画成 PNG：

| variant | 尺寸 | 用途 |
|---|---|---|
| `card` | 1080×1440（3:4） | 保存、转发的主卡 |
| `og` | 1200×630 | 链接预览图（OG） |

两种图都**不含宠物照片**：照片窗口里画的是按毛色选的剪影。带照片的卡只在浏览器里合成（见 T6-7），服务端永远拿不到照片。

渲染链路：`满足 satori 约束的元素树 → satori（SVG，文字已转成路径）→ @resvg/resvg-js（PNG）`。satori 只支持 Flexbox 子集（无 grid、`calc()`、`z-index`），不读 WOFF2，所以字体走 `docs/card-fonts.md` 里的子集 TTF。

## 版面（主卡，单位 px）

```
36    双线金框（外 2px 金，内 1px 暗金）
92    页眉：站名「毛相」（霞鹜文楷 64）+ 副题；右上角 116×116 朱砂印，写日柱纳音命格名（如「大林木命」）
240   照片窗口 640×600，金边 6px、圆角 28；窗口里是剪影
866   宠物名（霞鹜文楷，96→44 自适应字号，居中）
996   三柱：年、月、日，各列「干支 + 干五行·支五行 + 柱名」，五行用五色
1156  左：一句古籍引文 + 出处（40→26 自适应字号）；右：140×140 二维码 + 「扫码看完整解读」
1356  页脚声明「仅供娱乐」
```

几何常量在 `lib/card/geometry.ts`，服务端出图和浏览器端合成共用同一份。

## 自适应与溢出

satori 没有「自动缩字号」。出图前用 satori 自己把文字量一遍（`lib/card/measure.ts`），从大到小挑第一个放得下的字号：

- 宠物名：单行，超宽就缩字号，最小 44（OG 32）。名字最长 12 字，`sanitizeName` 还会去掉字体里没有的字符（emoji、生僻字），见 `docs/card-fonts.md`。
- 引文：多行，高度放不下就缩字号，最小 26（OG 20）。**引文不截断、不改写**；最小字号也放不下时退回 `card.json` 的题词（不带出处），`RenderResult.quoteUsed` 会说明用了哪个。古籍里最长的可展示引文 57 字，主卡上能放下。

`render.ts` 里的 `findOverflows` 用 satori 的 `onNodeDetected` 拿到每个文字节点的实际盒子，查两件事：文字是否越出内框安全区；`key="box:xxx"` 的固定宽高容器里的文字是否超出容器。结果放在 `RenderResult.overflows`，测试断言它为空。出图本身不会因为溢出而失败。

## 主题：`species/<id>/card.json`

由 `lib/card/types.ts` 里的 zod schema 校验（`CardThemeSchema`）。要点：

- `brand`、`labels`：站名、副题、柱名、声明、占位名等文案，**业务代码里不写这些字**。
- `palette`：墨、宣纸、金、朱砂与五行五色，默认取自 `app/globals.css` 的主题变量。
- `fallbackQuote`：没有可用引文时的题词，用通行俗语，不冒充古籍，所以不带出处。
- `coatFeature`：从特征 JSON 里读哪一项来选剪影；`silhouette.groups` 按声明顺序用取值关键字匹配，**先命中先得**，所以「黑白」「黄白」要排在「黑」「白」「黄」前面。都不中用 `defaultGroup`。
- `silhouette.asset`：SVG 文件，`{{fill}}`、`{{accent}}`、`{{patch1}}`、`{{patch2}}`、`{{stripes}}`、`{{patches}}` 在渲染时被替换。

加新物种（例如狗）只需要：`species/<id>/card.json` + `assets/`，在注册表登记。`species/_fixture-dog/` 是狗桩，CI 里用它验证「不改代码也能出图」。

## 改了版式之后

1. 把 `lib/card/types.ts` 的 `CARD_TEMPLATE_VERSION` 加一（它是出图缓存键的一部分）。
2. `UPDATE_CARD_BASELINES=1 npm test` 更新 `tests/card/__baselines__/`（缩略图基线，比对容差为平均绝对差 2.5/255，跨平台抗锯齿差异不会误报）。
3. `npx tsx scripts/card/preview.ts` 把样例卡渲染到 `.data/card-preview/`，肉眼看一遍。

## 度量（本地，Node 22，单核串行）

渲染一张主卡约 0.15 到 0.25 秒（布局测量 + satori + resvg），PNG 约 100 到 140 KB，OG 图约 70 KB。`tests/card/render.test.ts` 里有 p95 < 1.5 秒与体积 ≤ 600 KB 的断言。
