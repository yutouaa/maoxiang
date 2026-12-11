# 站点前端（T2）

页面、组件、文案和前端测试的约定。契约以 `lib/contracts` 为准，本文只写前端这一侧怎么用。

## 目录

| 位置 | 内容 |
|---|---|
| `app/page.tsx` | 品牌首页：从物种注册表列出已登记文案的物种 |
| `app/[species]/page.tsx` | 输入页（猫名、性别、三种生日模式、照片） |
| `app/[species]/r/[id]/page.tsx` | 结果页（动态路由，`noindex`） |
| `app/[species]/about`、`legal` | 信息页：关于本站、免责声明与隐私说明（各物种各一份，来自该物种的 `copy.json`） |
| `components/ui/` | 主题与基础组件（Seal、Chip、Card、Divider、Button、Notice、PageShell、ChoiceGroup 等） |
| `components/input/` | 输入页：校验（`validate.ts`）、日期选择、照片选择、表单 |
| `components/photo/` | 照片前处理（`prepare.ts`、`exif.ts`）和内存暂存（`store.ts`） |
| `components/result/` | 结果页各块：盘面、流年流月、识别芯片、解读、依据标签、引文、分享位 |
| `components/api/` | 编排接口客户端（`client.ts`）、错误翻译、本机结果记录 |
| `components/copy/` | `copy.json` 的 schema、占位符替换、服务端加载 |
| `species/<id>/copy.json` | 页面文案（含 `result` 与 `info` 两块） |

页面和组件里不写任何物种字面量（`npm run check:species` 守卫），一切称呼、书名、示例都从 `copy.json` 取。
`tests/t2/species-pages.test.tsx` 用狗桩的 `copy.json` 渲染全部页面，断言没有猫的字样漏出来，证明加物种只补数据。

## 加一个物种，前端要做什么

在 `species/<id>/` 放一份 `copy.json`，字段见 `components/copy/schema.ts`（契约里的枚举，比如照片拒绝原因、降级原因、段落键，每个取值都必须有文案，缺了校验会报错）。页面代码一行不动。
`species/<id>/features.json`（T5 维护）存在时，结果页的特征芯片可点开修改；不存在时芯片只读，不影响其他功能。

## 结果页的状态

`components/result/state.ts` 是一个纯 reducer，接契约的事件流：

| 阶段 | 页面表现 |
|---|---|
| 盘面就绪 | 三柱表、五行条、流年流月；解读按钮可用 |
| 识别可改 | 芯片显示来源（AI 识别、已手选、待核对），点开改选，保存按全量清单 `PUT features` |
| 解读流式 | 「推演中」，文字逐段出现，光标闪烁；`reset` 事件清掉已出现的内容重来 |
| 降级 | 提示原因，页面标明「由规则条文生成」 |
| 完成 | 每段带「古籍」或「推演」标签；引文用 `<details>` 展开，显示书名、来源层级、逐字原文 |

`error` 事件、流在 `done` 前断开、HTTP 429、记录不存在（404）都有各自的中文提示，能重试的给重试按钮。
引文只显示服务端事件里带的 `quote` 字段，前端不拼接、不改写。

## 照片前处理

`components/photo/prepare.ts`：解码（`<img>` + object URL）→ 判断浏览器是否已按 EXIF 转正（用一张 orientation=6 的探测图）→ 没转正就自己按 EXIF 方向画 → canvas 重绘（透明底填白）→ 长边 ≤ 1280 → JPEG 质量从 0.86 往下找，必要时再缩小，直到约 ≤ 500 KB。canvas 重新编码天然丢掉全部元数据（EXIF、XMP、GPS）。

处理后的照片只放在内存（`components/photo/store.ts`），页面刷新即丢，不进 localStorage、IndexedDB 或任何存储。结果页用它上传识别，T6 的分享卡用它在浏览器里合成。

HEIC、损坏文件、非图片都给可读的中文错误；SVG 不收。

## 本机记录

`components/api/local.ts` 在 localStorage 记 `maoxiang.readings.v1`：结果编号、物种、猫名、删除凭证、创建时间，**不含生日**。删除结果时凭证不在本机会说明「只能在起盘的设备上删除」，不发请求。

## 分享位与分享预览（T6）

结果页解读完成后出现「分享」一节（`components/result/ShareSlot.tsx`），里面是 T6 的 `ShareCardPanel`：`ResultView` 直接渲染它，照片取自 `components/photo/store` 的 `peekPhoto(id)`，所以起盘时带了照片的话，面板在这个标签页里合成带照片的版本（不上传、不保存）；没有照片就是服务端出的剪影版。面板文案在 `species/<id>/copy.json` 的 `result.share`（T6 的 `ShareLabels` 每一项都要有）。分享位里不再画第二张卡、不放第二个下载按钮。
（服务端页面不能把函数当属性传给客户端组件，所以不能走「页面传 shareSlot」的接法，已删掉那个属性。）

结果页的 `generateMetadata` 用 `buildShareMetadata`：OG 图指向 `/api/{species}/card/{id}.og.png`（剪影卡），带 noindex，标题与描述用 `copy.json` 的 `result.meta`。服务端这里不读记录，所以标题里没有猫名，也不带任何输入。

## 测试

```
npm test                         # tests/t2/*：对比度、校验、EXIF、红线词、流状态、渲染快照、物种页
npm run build && PLAYWRIGHT_CHROMIUM_EXECUTABLE=… npx playwright test
```

- `e2e/support/mock-api.ts` 用 fixtures 拦截 `/api/{species}/readings**` 的 6 个接口，页面不依赖后端就能走完整流程。
- `e2e/support/fixtures.ts` 用 fs 读 fixtures：Playwright 的 ESM 加载器不认没有 `with { type: "json" }` 的 JSON 导入，所以不直接 import `@/fixtures`。
- 浏览器端不能 `fetch(blob:)`（CSP 的 `connect-src 'self'` 会拦），要检查预览图字节的用例单独用 `bypassCSP`。
- `e2e/flow-backend.spec.ts` 不拦截任何接口，直接对着 T1 的真路由（`MODEL_MODE=mock`，不联网、不要密钥）走「起盘、自动识别、生成解读、刷新、删除」整条主线。
- 「改特征」两个用例要等 `species/cat/features.json` 合并进来才会跑，之前显示为跳过。

## 约束备忘

- 缩放不禁用（viewport 没有 `maximum-scale`），按钮与链接触控区 ≥ 44 px，焦点环可见，对比度 AA（`tests/t2/contrast.test.ts` 校验主题色）。
- 页面只请求本域名（外域请求为 0，由 e2e 断言）。
- 红线词（改运、消灾、化煞、大师等）扫描覆盖 `app/`、`components/` 源码和全部物种的 `copy.json`。
- 信息页是纯静态文本，不放运营方信息字段；含「仅供娱乐」「照片不保存」「数据发往模型」三类声明。
