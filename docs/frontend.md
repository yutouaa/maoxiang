# 站点前端（T2）

页面、组件、文案和前端测试的约定。契约以 `lib/contracts` 为准，本文只写前端这一侧怎么用。

## 目录

| 位置 | 内容 |
|---|---|
| `app/page.tsx` | 品牌首页：从物种注册表列出已登记文案的物种 |
| `app/[species]/page.tsx` | 输入页（猫名、性别、三种生日模式、照片） |
| `app/[species]/r/[id]/page.tsx` | 结果页（动态路由，`noindex`） |
| `app/[species]/lore`、`lore/[id]` | 古籍条文总表与条目页，静态生成；数据取 `lib/lore` 的展示集（隐藏、贬义、暂不展示的条目没有页面） |
| `app/account/page.tsx` | 账号页（登录、我的结果、认领本机结果、退出、注销；`noindex`），说明见 `docs/auth.md`。**物种 id 不能与 `app/` 下的站点级路由同名**（`tests/auth/account-ui.test.tsx` 守着） |
| `app/[species]/about`、`legal` | 信息页：关于本站、免责声明与隐私说明（各物种各一份，来自该物种的 `copy.json`） |
| `components/ui/` | 主题与基础组件（Seal、Chip、Card、Divider、Button、Notice、PageShell、ChoiceGroup 等） |
| `components/input/` | 输入页：校验（`validate.ts`）、日期选择、照片选择、表单 |
| `components/photo/` | 照片前处理（`prepare.ts`、`exif.ts`）和内存暂存（`store.ts`） |
| `components/result/` | 结果页各块：盘面、流年流月、识别芯片、解读、依据标签、引文、分享位。`vocab.ts` 只有词表类型与 `findAtom`（浏览器里用），解析词表的 `vocab-parse.ts` 要用 zod、只给服务端页面用；`result-copy.ts` 是结果页用到的那几块文案（`pickResultCopy`） |
| `components/api/` | 编排接口客户端（`client.ts`，不依赖 zod）、解读事件流（`stream.ts`，只有结果页用，点「生成解读」时才动态加载）、错误翻译、本机结果记录 |
| `components/credits/` | 点数：页头右上角的余额、「点数不够了」弹框；流程里不写点数字样，说明见 `docs/credits.md` |
| `components/account/` | 账号页：登录表单、已登录视图、点数、我的结果；浏览器端不带 zod 与 Better Auth |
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
| 识别可改 | 芯片显示来源（AI 识别、已手选、待核对），点开改选，保存按全量清单 `PUT features`。解读在写或已写好时整块只读（面相是解读的依据；写失败则解锁） |
| 解读流式 | 「推演中」，文字逐段出现，光标闪烁；`reset` 事件清掉已出现的内容重来 |
| 降级 | 提示原因，页面标明「由规则条文生成」 |
| 完成 | 每段带「古籍」或「推演」标签；引文用 `<details>` 展开，显示书名、来源层级、逐字原文 |

窄屏单列时解读卡排在盘面、流年流月、面相之后，「生成解读」改为吸在屏幕底部（`components/result/GenerateBar.tsx`，上面一行写明按哪些面相写、可点回去改）；宽屏仍在解读卡里，任何时候页面上只有一个。它必须是两栏网格的兄弟而不是网格子项：吸底的网格子项只能在自己那一格里动。`.btn` 自己定了 `display`，要按断点藏按钮得藏它的外层。

`error` 事件、流在 `done` 前断开、HTTP 429、记录不存在（404）都有各自的中文提示，能重试的给重试按钮。
引文只显示服务端事件里带的 `quote` 字段，前端不拼接、不改写。

## 古籍条目页

`/[species]/lore` 是总表（按书、门类分组），`/[species]/lore/[id]` 是每条可展示条目一页，`generateStaticParams` 按物种和展示集生成，其余编号 404。页面只显示 `quote` 原文和出处字段，原文原样输出；相关条文只链到展示集里有的条目。结果页每条引文展开后有「查看条目页」链接，指向同一条。
`tests/t2/lore-pages.test.tsx` 不依赖加载层的过滤，直接读数据文件自己数可展示条数（猫是 103），断言页面数相等、每页原文逐字相同、隐藏与贬义条目没有页面。

## 照片前处理

`components/photo/prepare.ts`：解码（`<img>` + object URL）→ 判断浏览器是否已按 EXIF 转正（用一张 orientation=6 的探测图）→ 没转正就自己按 EXIF 方向画 → canvas 重绘（透明底填白）→ 长边 ≤ 1280 → JPEG 质量从 0.86 往下找，必要时再缩小，直到约 ≤ 500 KB。canvas 重新编码天然丢掉全部元数据（EXIF、XMP、GPS）。

处理后的照片只放在内存（`components/photo/store.ts`），页面刷新即丢，不进 localStorage、IndexedDB 或任何存储。例外是从照片里抠出来的那一只：存在本机 IndexedDB，用来换掉画里默认的那只，用户可以随时删（见 [art.md](art.md#换成用户自家的那只)）。没抠过图的访客不会碰这个库，连库都不建：localStorage 里有个 `maoxiang.own-pet.stored` 标志（`'1'` 有、`'0'` 没有，没标志当不知道，见 [pet-cutout.md](pet-cutout.md#安全与隐私)）；抠图的后处理在专用 worker 里跑，不占主线程。结果页用它上传识别，T6 的分享卡用它在浏览器里合成。

HEIC、损坏文件、非图片都给可读的中文错误；SVG 不收。

## 本机记录

`components/api/local.ts` 在 localStorage 记 `maoxiang.readings.v1`：结果编号、物种、猫名、删除凭证、创建时间，**不含生日**。删除结果时凭证不在本机会说明「只能在起盘的设备上删除」，不发请求。 传照片、改面相、生成解读也带上这个凭证，服务端据此认出起盘的人（见 [contracts.md](contracts.md)）；localStorage 写不进时，刚起盘的凭证留在内存里，刷新前都有效。

## 分享位与分享预览（T6）

结果页解读完成后出现「分享」一节（`components/result/ShareSlot.tsx`），里面是 T6 的 `ShareCardPanel`：`ResultView` 直接渲染它，照片取自 `components/photo/store` 的 `peekPhoto(id)`，所以起盘时带了照片的话，面板在这个标签页里合成带照片的版本（不上传、不保存）；没有照片就是服务端出的无照片版。面板文案在 `species/<id>/copy.json` 的 `result.share`（T6 的 `ShareLabels` 每一项都要有）。分享位里不再画第二张卡、不放第二个下载按钮。

**靠近视口才加载**：卡片 PNG 约 1.5 MB，分享位在结果页首屏下面 3 屏多的地方，没人滚到那里就不该花这笔流量（服务端也少出一次图）。`ShareCardPanel` 在根节点上挂 `IntersectionObserver`（`rootMargin: '600px 0px'`），靠近之前只画 3:4 的占位框（不挂 `<img>`，不取模板，不合成）；靠近后才取卡片、给 `<img>` 设 `src`、合成。有自家抠好的猫时，猫与窗口底画、脚前花草三张图在靠近的那一刻就并行去取，不等卡片模板。不用原生 `loading="lazy"`：Chrome 在慢网下的预取阈值约 2500px，卡片只在首屏下 2000 多 px，反而会立刻去取。浏览器没有 `IntersectionObserver` 就直接加载；焦点进了面板（Tab 到「保存卡片」）也算靠近。**写测试要看卡片，先把面板滚进视口**（`await panel.scrollIntoViewIfNeeded()`），否则 `<img>` 还没有 `src`。

同一模式的检查（2026-12-23）：合盘页（`components/hepan`）与认定书（`components/quiz`）进页时没有大图与大 PNG 请求（最大的是各页共用的画卷与字体），卡片 PNG 是点了按钮之后才 POST 出图；两页各自的脚本比 `/cat/about` 只多 12～17 KB gz，没有值得延后的大组件，所以没有套这个模式。以后这两页要是进页就预取卡片或模板，照 `ShareCardPanel` 的做法延到用户靠近或操作时。
（服务端页面不能把函数当属性传给客户端组件，所以不能走「页面传 shareSlot」的接法，已删掉那个属性。）

结果页的 `generateMetadata` 用 `buildShareMetadata`：OG 图指向 `/api/{species}/card/{id}.og.png`（没放照片的那一版），带 noindex，标题与描述用 `copy.json` 的 `result.meta`。服务端这里不读记录，所以标题里没有猫名，也不带任何输入。

## 手机走查与可访问性（T2-5）

用例在 `e2e/mobile.spec.ts`、`tablet.spec.ts`、`a11y.spec.ts`、`wechat.spec.ts`、`network.spec.ts`；它们共用的「页面与状态」清单在 `e2e/support/walkthrough.ts`（首页、输入页、两个信息页、古籍总表与条目页、结果页的 7 个状态、账号页的 5 个状态、两种 404）。**新增页面或状态，先往这份清单里加一项**，手机走查与 axe 扫描就会自动覆盖。

| Playwright 项目 | 设备 | 引擎 | 跑什么 | 默认 |
|---|---|---|---|---|
| `chromium` | 桌面 Chrome | Chromium | 其余全部用例，外加 `a11y` | 是 |
| `phone-small` | Galaxy S5（360×640） | Chromium | `mobile`、`a11y` | 是 |
| `phone-large` | Pixel 7（412×839） | Chromium | `mobile`、`a11y`、`network` | 是 |
| `tablet` | 平板竖放（820×1180） | Chromium | `mobile`、`tablet`（平板自己的版式：盘面分两半、分享卡左图右按钮、横放时左栏不在栏里滚） | 是 |
| `phone-wechat` | Pixel 7，UA 末尾带 `MicroMessenger/8.0.49` | Chromium | `wechat` | 是 |
| `webkit-phone-small` | iPhone SE（320×568） | WebKit | `mobile`、`a11y`、`login-gate`、`pet-cutout`、`page-turn` | 本机否（`E2E_WEBKIT=1` 打开）；CI 在 `e2e-webkit` 作业里跑 |
| `webkit-phone-large` | iPhone 14 Pro Max（430×740） | WebKit | `mobile`、`a11y` | 本机否（`E2E_WEBKIT=1` 打开）；CI 在 `e2e-webkit` 作业里跑 |

WebKit 要另装：`npx playwright install webkit`（Linux 上再 `npx playwright install-deps webkit`）。WebKit 项目默认不进配置，免得没装就报错；CI 里由单独的 `e2e-webkit` 作业（Linux）安装并跑这两个项目。本机或容器里这样跑：

```
npm run build
E2E_WEBKIT=1 PLAYWRIGHT_CHROMIUM_EXECUTABLE=… npx playwright test --project=webkit-phone-small --project=webkit-phone-large
```

**走查清单（每页每状态都要过，对应 `mobile.spec.ts`）**

1. 不横向溢出：没有任何元素的右缘超出屏宽，页面也不出现横向滚动条（自己能滚动的容器除外）。
2. 允许缩放：`viewport` 里没有 `maximum-scale` 与 `user-scalable=no`。
3. 触控目标：按钮、下拉框、单选与复选的标签、`summary`、独立成块的链接高度 ≥ 44 px；夹在整段文字里的行内链接按 WCAG 豁免。
4. `<html lang="zh-CN">`，每页有且只有一个 `<h1>`。
5. 主线走得通：输入页起盘、结果页、生成解读、分享面板；分享卡不撑出屏宽；选照片后预览不超屏宽。
6. 空态与错误态都是中文：未知路径与未登记的物种是 `app/not-found.tsx`（带回首页），记录不存在、取记录失败、渲染出错（`app/error.tsx`）都有说明和出路。
7. 首页与输入页有标题、描述、`og:*`；主题色 meta 存在；外域请求为 0。

**axe（`a11y.spec.ts`）**：`@axe-core/playwright`，规则集 `wcag2a / wcag2aa / wcag21a / wcag21aa / best-practice`（含颜色对比度 AA），对每页每状态以及「展开引文后」「确认删除后」「输入页错误摘要出现后」扫描，**严重项与其余项都要求为零**。另有键盘用例（只在 Chromium 跑，WebKit 默认不把链接与按钮放进 Tab 序列）：跳转链接是第一站，每一站焦点可见，回车触发「跳到正文」「生成解读」「展开引文」。

**微信（`wechat.spec.ts`）**：UA 带 `MicroMessenger` 时分享面板显示「在微信里请长按图片保存。」，卡片是真 `<img>`；普通 UA 没有这句话。真机里微信 WebView 的行为不在本期范围。

**弱网（`network.spec.ts`，仅 Chromium）**：CDP 限速到 Chrome 的 Fast 3G（1.6 Mbps / 750 Kbps / 562.5 ms）。输入页 15 秒内可用；结果页加载态（`aria-busy`）→ 盘面；解读慢慢到时一直显示「推演中」。另外用 `route.abort("internetdisconnected")` 模拟断网：起盘、取记录、解读三处都给「网络不通」与重试，网络回来后能继续，已填内容不丢。

**Lighthouse（容器里的趋势参考，不进 CI）**：`lighthouse@12` 装在仓库外的临时目录，对 `next start`（`MODEL_MODE=mock`）的生产构建跑移动端预设（Moto G Power，模拟 Slow 4G）。

```
CHROME_PATH=/opt/pw-browsers/chromium lighthouse http://127.0.0.1:3200/cat \
  --chrome-flags="--headless=new --no-sandbox" --only-categories=performance,accessibility,best-practices,seo
```

2026-12-11 的一次结果（验收线：性能 ≥ 80）：

| 页面 | 性能 | 无障碍 | 最佳实践 | SEO | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|
| `/` | 96 | 100 | 100 | 100 | 2.2 s | 190 ms | 0 |
| `/cat` | 95 | 100 | 96 | 100 | 2.5 s | 170 ms | 0 |
| `/cat/about` | 98 | 100 | 100 | 100 | 2.2 s | 100 ms | 0 |
| `/cat/legal` | 99 | 100 | 100 | 100 | 2.0 s | 70 ms | 0 |
| `/cat/r/<id>` | 93 | 100 | 96 | 60 | 2.7 s | 210 ms | 0 |

结果页 SEO 60 是有意的：分享链接带 `noindex`，不让搜索引擎收录某户人家的猫。

**这一轮走查修掉的问题**：① 所有页面没有站点图标，浏览器请求 `/favicon.ico` 得 404，控制台报错，补了 `app/icon.svg`（朱砂印「相」，笔画画成，不依赖字体）；② 结果页加载态很矮，记录到了之后页脚被推下去，算一次 0.166 的布局偏移，加载态改为撑满一屏，CLS 回到 0；③ 页头链接的 `aria-label`（「毛相，回到首页」）与可见文字不一致，违反 WCAG 2.5.3，去掉，名字就取可见文字「毛相」；④ 盘面里竖排干支用 `aria-label` 挂在无角色的 `span` 上，是被禁止的写法，改为 `sr-only` 文字加视觉竖排（`aria-hidden`）；⑤ 「古籍」「推演」依据标签同样用了 `aria-label`，改为 `sr-only` 补充说明；⑥ 没有中文的 404 与错误页（用的是 Next 默认英文页），补了 `app/not-found.tsx`、`app/error.tsx`；⑦ 取记录失败的状态没有 `<h1>`，补了标题（`result.loadFailedTitle`）。

## 动效约定

动效全部是 CSS，不引入动效库；除了主按钮自己扫光（见下表 `.btn-primary`）与上下页切换（见下面「上下页切换」）两处各挂了一个小组件，不增加客户端脚本体积；节奏借鉴青囊的思路（统一一条先快后慢的曲线、入场错开、光泽扫过），素材与文案不借用。变量与类都在 `app/globals.css`：

| 名称 | 作用 |
|---|---|
| `--ease-ink`（Tailwind 里是 `ease-ink`）、`--dur-fast / base / slow` | 整站共用的缓动曲线与三档时长（0.18 / 0.3 / 0.8 秒） |
| `.reveal` | 首屏入场（上浮加淡入）；`style={{ "--i": n }}` 给一串元素错开，每格 70 ms |
| `.ink-in` | 墨迹晕开（由淡而糊到清晰），给新出现的文字；同样吃 `--i`，每格 80 ms |
| `.scroll-reveal` | 进入视口才浮起，靠 `animation-timeline: view()`，不支持的浏览器直接显示 |
| `.card-hover` | 可点卡片的悬停上浮与金线加深，仅在有悬停能力的设备上生效 |
| `.skeleton` | 占位骨架，金色微光扫过 |
| `.btn-primary` | 悬停或聚焦时光泽扫过；加 `data-sheen="idle"` 的主按钮每隔几秒自己扫一次。自己扫的这个是无限动画，按钮在视口外时浏览器仍每秒产 60 帧，所以带 `sheen` 的按钮里多挂一个 `components/ui/SheenGate.tsx`（客户端小组件，`IntersectionObserver` 给按钮写 `data-in-view`），样式在没有 `data-in-view` 时 `animation-play-state: paused`，进入视口后从暂停处接着走。`Button`、`LinkButton` 本身仍是服务端兼容组件，没有 `sheen` 的按钮不带脚本。按钮一进页面就在视口里的页面（账号页的登录按钮）门控后仍在扫，要降只能限循环次数，那是可见变化，没做 |
| `.site-header` | 吸顶页头，滚动后才显出底线与阴影；`html` 的 `scroll-padding-top` 给它留位置，键盘聚焦不会被盖住 |

**减少动效**：系统设置里选了「减少动效」时，文件末尾的 `prefers-reduced-motion` 块把所有动画与过渡收成瞬间完成，滚动驱动的入场直接显示。新加动画不用另写这一套，但**不要**依赖 `animationend` 事件。

**上下页切换**（`components/ui/PageTurn.tsx`，样式在 `globals.css`「上下页切换」）：整站当成一卷横着展开的画，去下一页往左展，回上一页往右收，接缝处压一道红绫（手卷里隔开前后两段的「隔水」）。

- **方向自动判断，新页面、新链接什么都不用写**：点链接时回到上级（路径是当前页的前缀）算往前收，其余往后展（`components/ui/page-turn.ts`）；浏览器的后退、前进看历史记录里的先后（没有 Navigation API 的老浏览器分不出前进，一律当后退）。方向写在 `html` 的 `data-turn` 上，样式按它选动画。
- **点链接走 View Transitions**：组件在根布局里，路径一变就换 `key`，React 因此开始一次过渡；新旧两页就是 `root` 的两张快照。`html` 上内联写着 `view-transition-name: root`，不写的话 React 会把 `root` 的快照撤掉，整页就不动了。页头靠 `.site-header` 的 `view-transition-name` 留在原地。所以**不要再加 `template.tsx` 或在页面外面包 `<ViewTransition>`**，会和整页滑动打架。
- **后退、前进走后备**：React 为了还原滚动位置，不给 popstate 做过渡，这时由 `.page-turn` 自己当一张空白的绢，盖住新页再抽走，方向一样；不支持 View Transitions 的浏览器点链接也走这条。iOS 左滑返回这类系统自带动画的手势（`hasUAVisualTransition`）不再叠一层。
- **曲线单用 `--ease-turn`、时长 `--dur-turn`**（0.62 秒）：横穿整个屏幕的东西用 `ease-ink`，头 60 毫秒就过了一半，看不清怎么走的。只有翻页用它。
- **按下就翻完**：过渡期间浏览器只画快照，页面本身点不到。所以手指或鼠标一按下就把这一次翻完：触屏上这一下照样点中、照样能接着滑；鼠标的这一下只收掉动画，要再点一次。翻到一半按后退，先收掉上一次再往回翻。都靠让动画 `finish()`，**不要用 `skipTransition()`**：过渡还没准备好时跳过，React 会报错；在 popstate 里跳过，还会把 React 压着没提交的下一次换页放出来，弄乱历史记录。
- 测验里的上一题、下一题同一个方向（`components/quiz/quiz.css` 的 `.quiz-page`）。
- **刚点开就按后退**：过渡还在准备（慢机器上等字体，可达半秒）时，React 不肯当场提交后退，要等前一次整段翻完，浏览器还原的滚动位置就落在了错的页面上。所以 popstate 里先用 `flushSync` 让 React 把前一次收尾，后退再照常当场换页。
- **页内锚点也用 `Link`**，不写 `<a href="#…">`：原生锚点留下的历史记录不带路由状态，之后从别的页按后退回到它，地址变了页面却不动。跳转链接（「跳到正文」）例外，它要靠原生行为挪焦点。
- 用例在 `e2e/page-turn.spec.ts`。

**写新动效的规矩**：只动 `transform`、`opacity`、`filter`（走合成层，不触发重排）；用 `--ease-ink` 与三档时长，不另起数字；无限循环的动画只放在装饰层（`aria-hidden`），不能出现在正文上。无限循环的动画还要想「在视口外时还跑不跑」：浏览器不会因为元素滚出视口就停它，要么像 `SheenGate` 那样暂停，要么别用无限循环。

## 客户端体积：输入页不带 zod，结果页首载也不带

契约的校验器（zod，约 130 KB，gzip 后约 36 KB）只有「生成解读」要用（逐行校验解读事件流）。输入页只发请求、做表单校验，不该为此多下载一份；结果页也只在点按钮时才用到，首载同样不带。规矩：

- 浏览器端代码对契约**只用 `import type`**；要取运行时常量，从不依赖 zod 的子模块取：路径与请求常量在 `@/lib/contracts/api-paths`，年份与名字长度上限在 `@/lib/contracts/pet-limits`。两者由 `api.ts`、`pet.ts` 重新导出，从 `@/lib/contracts` 取到的名字与值不变。
- 不要在输入页的组件里写 `from "@/lib/contracts"` 这类值导入：总入口（barrel）会把所有校验器一起拖进来，打包器无法摇掉。
- **结果页有两条路径会把 zod 拖进首载，都已断开**：① `components/result/vocab.ts` 被 `GenerateBar`、`FeatureChips` 按值导入（为了 `findAtom`），所以它只留词表类型与 `findAtom`；解析词表要用 zod 的 `parseVocab` 在 `vocab-parse.ts`，只给 `app/[species]/r/[id]/page.tsx`（服务端）用，**不要从 `vocab.ts` 重新导出它**。② 事件流 `components/api/stream.ts` 在 `ResultView.generate()` 里 `await import("../api/stream")`，不是静态导入；主人在页面空闲时（`requestIdleCallback`，没有就等 2 秒）先把它取下来，第一次点「生成解读」不用等，已经有解读的结果与访客不取。动态加载失败（比如点按钮时断网）走「解读没有成功」的提示，点重试可恢复。
- `tests/t2/client-bundle.test.ts` 从输入页的客户端入口顺着值导入往下爬，爬到 zod 就红，并打出路径；结果页首载的守卫是 `ResultView.tsx`、`vocab.ts` 两个入口（`await import()` 不算静态依赖，正是想要的），探测本身用 `components/api/stream.ts`、`vocab-parse.ts` 验证（它们必须爬得到 zod，否则守卫形同虚设）。
- 结果页只收它用得到的文案：`result`、`pet`、`input.photo`、`input.photoErrors`（类型 `ResultViewCopy`，页面用 `pickResultCopy` 取），整份 `copy.json` 序列化进 HTML 会多出约 3 KB gz（首页、信息页、古籍的文案）。`ResultView` 要用 `copy` 里别的块，就加进 `components/result/result-copy.ts`，别改回传整份。

## 加载顺序与缓存

- **静态图的缓存头**：`/art/*`、`/pets/*`、`/icon.svg` 是 `public, max-age=86400, stale-while-revalidate=604800`（`next.config.ts`，只在生产构建里带，`next dev` 不缓存）。回访时不再逐张条件请求；同一张图被 `<img>`（no-cors）和 CSS `mask-image`（cors）各取一次，两份缓存条目都直接走磁盘。文件名不带哈希，所以**换图要换新文件名**（[art.md](art.md)「换照片」）。`/fonts/*.woff2`、`/pet-cutout/*`、`/_next/static` 本来就是 immutable。
- **红绫预载**：内页题头（`components/ui/PageHead.tsx`）与输入页（`app/[species]/page.tsx`）在服务端渲染时调用 `react-dom` 的 `preload("/art/damask.webp", { as: "image", fetchPriority: "high" })`，输出 `<link rel="preload">`（动态页还有 `Link` 响应头）。这两处的最大内容绘制是 CSS 背景里的红绫，不预载就要等样式表下完才去发现它。同源不需要 preconnect，CSP 不用动。Next 会把 `app/not-found.tsx` 序列化进每页的 flight 数据，里面的 `PageHead` 也会执行 `preload`，所以首页响应头里也有这一条，无害。
- **`/account` 的加载占位**：`AccountView` 的加载态把墨滴放在一个与未登录登录卡同高的盒子里（`min-h-[17.9rem] min-[25rem]:min-h-[16.4rem] sm:min-h-[15.9rem]`，360 到 390px 宽的手机约 286px，再宽一点的 262px，桌面 254px；改了登录卡的排版要重量一次），会话回来换成登录卡时页脚不再下移（CLS 0.06 -> 0）。**预留只加在加载分支**，不要加在 `app/account/page.tsx` 的 `section` 上：「账号功能暂未开放」「请求失败」两态比登录卡矮，会多出一截空白。已登录态的高度不同，不求吻合。代价是另外两态（账号功能未开放、请求失败）回来时页脚会从占位高度上移约 110～140px（CLS 约 0.04，低于 0.1 的「良好」线；默认的未登录首访是 0）。测手机 CLS 要带 Fast 3G 加 4 倍 CPU 降速：不降速时 Playwright 的手机仿真会把加载后几百毫秒内的偏移标成 `hadRecentInput`，不计入。

## 结果页的两栏

宽屏（`lg` 起）左栏（盘面、流年流月）吸顶，读右边解读时盘面一直在眼前：`.result-aside`（`app/globals.css`，`position: sticky`，`top` 是页头加留白）。左栏有 1000 多 px，比多数笔记本的视口还高，只写 sticky 会让下半截够不着，所以高度封顶在「视口减页头与留白」，超出的部分栏内滚动；视口够高时是一整块，没有滚动条。窄屏单列，不吸顶也不封顶。

平板横放也是两栏，但手指在栏里滑会和整页的滚动打架，所以没有悬停的触屏（`hover: none`）不封顶、不在栏内滚：左栏跟着页面往上走，走到底边露出来再停住（`position: sticky` 加 `bottom`、`align-self: end`）。

## 版式（12-25）

字号、行高、字距、栏宽只有一套，写在 `app/theme.css`（`--text-*`）。Tailwind 自带的 `text-sm`、`text-lg` 那一套清掉了，写了也不生效；组件里不要再写 `text-[…]`、`leading-*`、`tracking-*`，`tests/t2/typography.test.ts` 会拦。先想这行字是什么身份，再取对应的一档：

| 类 | 大小（手机 → 电脑） | 给谁用 |
|---|---|---|
| `text-title` | 36 → 54 | 一页一个的大标题 |
| `text-section` | 30 → 46 | 首页各段的标题、测验的标题 |
| `text-figure` | 36 | 流年流月的干支、余额这类单独的大字 |
| `text-card` | 24 → 29 | 卡片标题、说明页的小节标题 |
| `text-item` | 20 → 23 | 卡片里一项的标题：三步、入口、解读的小节、五行分布 |
| `text-label` | 17 → 18 | 项目名、导航、按钮：小楷写的小字，再小就看不清了 |
| `text-read` | 18，行高 1.9 | 要一句句读的：解读、说明页正文、日主那一句 |
| `text-body` | 17，行高 1.8 | 缺省的正文 |
| `text-note` | 15，行高 1.7 | 说明、出处、日期 |
| `text-tag` | 14 | 标签、页头小字 |

- **标题和正文要拉开**：卡片里一项的标题至少是正文的 1.2 倍，不要用「大一号」来区分，差一两个像素等于没分。
- **小楷只写标题、项目名、按钮**，不小于 17px；成句的话都用文楷。
- **一行不超过 34 个字**：成段的文字套 `.measure`（解读用 `.reading`）。
- **一张卡里只有一条左边线**：表单右栏的内容（选项、说明、照片、展开的解释）都从同一处起笔；几张并排的卡，字离卡边的距离一样。
- **标签放进段首**：「古籍」「推演」用 `.run-in` 排在第一行开头，不单占一行。
- **换行看意思**：短的介绍、标题套 `Clauses`，只在标点处换行，书名号不拆。居中的短句用 `text-balance!`（全站 `p` 已经设了 `pretty`，不加 `!` 盖不过它）。
- **两个标点挨着**时前一个收掉半个字宽，由字体自己带着（[card-fonts.md](card-fonts.md)「标点挤压」），不用在页面上处理。

**各种屏宽怎么排**

| 屏宽 | 怎么排 |
|---|---|
| 不到 640 | 一列。项目名在左、内容在右；照片那一项上下叠 |
| 640–767（大手机横放） | 首页三步每张左图右字 |
| 768–1023（平板竖放） | 正文左右与页头、页脚对齐，不居中缩进；三步三张并排，古籍那段左字右书页；盘面分左右两半；分享卡、认定书、合盘图左图右按钮；合盘两只并排 |
| 1024 起（平板横放、电脑） | 结果页两栏；说明页、账号页的正文收到 46rem 居中 |

- 盘面、分享卡看的是**自己有多宽**（`@container`，38rem），不是屏幕多宽：同一张盘面，在平板上通栏时分两半，在电脑的左栏里还是一列。
- 出一张竖图的页面用 `.cert-page`（`__card`、`__head`、`__foot`），平板起自动左图右字。
- `ResultSkeleton`、`AccountView`、`CreditsCard` 里占位的高度是按现在的字号量的，改了字号要重新量，不然取到数据时页面会跳。

## 控件：朱笔圈选（12-23）

用户在三个方向里选定的控件样式：表单像一张信笺，一行一项，左边项目名、右边填的内容；选中的那个用朱笔圈起来。当天又按「边框看起来太硬」把线条整体放软：**没有实线边框**，能靠留白和底色分开就不画线。样式都在 `app/globals.css`，尺寸与颜色在 `app/theme.css`。写新页面照着用，不要另起一套边框和高度。

| 要做什么 | 用什么 |
|---|---|
| 一张纸 | `.frame`（`Card`）：圆角 `--radius-sheet`，没有边框，四周往里晕开一点颜色（`--sheet-glow`） |
| 分隔线 | 先想能不能只留白。要画就用 `.rule-t`、`.rule-b`（单根）、`.fade-rows`（清单、表格的行间）、`.rule-l`（竖的），两头都化开。不要写 `border-t border-line` |
| 小标题、引文前的记号 | `.brush-mark`，一点朱笔，不用竖条边框 |
| 提示、标签、删除确认 | `Notice`、`Chip`，或 `bg-(--wash)`、`bg-(--wash-alert)`：用淡色托出来，不描边 |
| 单选一组 | `ChoiceGroup`（radio）。选项字多时加 `long`，窄屏上项目名自己占一行；说明写进 `note`，读屏念组名时一并念到 |
| 不提交的切换、挑选 | `Choice`（`aria-pressed`），外面套 `.choices.choices--free` 自己换行 |
| 输入框、下拉 | `.slip-row` 里放 `.field-label` 与 `.field-input`；几个下拉并排套 `.field-group`；说明与报错用 `.slip-note`（报错加 `.slip-note--error`） |
| 按钮 | `.btn-primary` 实心朱红、`.btn-secondary` 淡朱晕染（在页面底色上时是白底加软影）、`.btn-ghost` 只有字；两个并排套 `.btn-row`（窄屏等分，宽屏按字宽） |
| 识别结果 | `.fade-rows` 里一行一项：项目、色样、取值、来源、「修改」。整行是按钮，名字就是行里看得见的字，不另写 `aria-label` |

- **只有一个高度**：输入框、下拉、按钮、选项行都是 `--control-h`（52px），圈本身 44px，够触控。
- **窄手机**：384px 及以下，年月日三个下拉和 `long` 的选项移到项目名下面占满整行，否则「2022 年」「12 月」会被箭头盖住。
- **线只画在要填字的地方**：输入框和下拉下面一道淡线，右头化开；聚焦或填错时换成朱笔划的一道（`--brush-line`），填错另有文字说明。两道线都画在 `background-image` 里，因为输入框没有伪元素。
- **笔触**：圈（`--ring`）、横划（`--brush-line`）、竖点（`--brush-dot`）都是有粗细变化的闭合形状，不是等宽的描边；换形状时改 `app/theme.css` 里的这三个。
- **选中不只靠颜色**：圈是形状，灰度下、色弱用户也分得出；圈是 `mask` 画的，减少动效时直接出现，Windows 高对比模式下换成系统的选中色。没有边框的信笺、按钮在高对比模式和「增强对比度」下会补上轮廓线。
- **字要落在框的正中**：按钮是小楷、下拉是文楷，小楷在构建时就挪到和文楷同一条中线，行高和基线都由文楷定（[card-fonts.md](card-fonts.md)「网页字体」）。改字体后量一次，别用 `padding-top` 去凑。

## skill 审查后的约定（12-15）

用 `docs/skills.md` 里的 skill 把前端从头审了一遍，留下这些约定，新代码照着写：

- **`Chip` 只作陈列**：依据标签、来源徽标、所涉特征这类只读的小方标。可点的选项用 `Choice`，识别结果用清单行（见下面「控件：朱笔圈选」）。
- **展开与焦点**：识别清单里可改的行用 `aria-expanded` + `aria-controls`（不写 `aria-haspopup="dialog"`）；Esc 取消，取消、保存成功、收起之后焦点回到触发它的那一行；保存失败焦点落到 `role=alert` 的错误提示。
- **播报要克制**：流式文字不进 live region，常驻一个 `role=status`，只在「开始写」与「写完」两处变化；视觉上的「推演中」墨滴对读屏隐藏，免得重复。识别状态（`feature-status`）外面也有一个常驻的 `role=status`。
- **按钮加载态用 `aria-disabled`**，不用 `disabled`：焦点不会因为按钮变灰而丢失（Playwright 仍把它当作不可用，`toBeEnabled` 能等）。
- **表单**：校验失败后焦点进错误摘要，摘要里的链接把焦点送进对应字段；同步 `useRef` 锁防重复提交；照片处理中提交按钮转圈而不是悄悄丢掉照片；生日下拉带 `autoComplete="off"`，免得浏览器填用户自己的生日。「拍照」按钮只在粗指针设备（`any-pointer: coarse`）上显示，电脑上它只会弹一个同样的文件框。照片前处理（`prepare`、`exif`）是动态 `import()`，悬停、聚焦、点击时预取。
- **结果页的拆分**：`ResultView` 只管取记录，`ResultBody` 持有识别、特征、解读流的状态；解读卡 `ReadingCard`、底部操作 `ResultActions` 各自 `memo`，流式生成期间盘面、流年流月、底部操作都不重渲染（用 DevTools hook 数过）。`FeaturePanel` 拆成 `FeatureChips`、`FeatureEditor`、`FeatureAdd`，四个本地状态合成一个 reducer。往结果页加东西，先想它会不会被每个 token 的更新拖着重画。
- **首页跑马灯能暂停**：滚动内容仍是 `aria-hidden`，上面盖一个透明复选框（点击、轻点、聚焦后按空格切换），悬停只在有悬停能力的设备上暂停；减少动效时静止。
- **古籍总表不用 `content-visibility: auto`**：整页约 505 个节点，实测页内强制重排从约 1.1 ms 到约 0.1 ms，没有可感知的收益，却带来 paint containment 裁掉焦点环、滚动抖动的风险。总表顶部是「按书与门类跳转」目录，条目页顶部是真面包屑（`nav` + `ol`），两处的锚点由 `components/lore/load.ts` 的 `bookAnchor`、`menAnchor` 共用。
- **取回命盘的播报**：`ResultView` 外层常驻一个 `role=status`，一开始是空的，记录取回后才写进 `copy.result.ready`（「命盘已取回。」）；live region 要先存在、文字后变化才会被念出来，所以它和骨架、各状态的内容是兄弟，不随状态换掉。
- **离开页面取消请求**：取记录、识别上传、解读流都带 `AbortSignal`，卸载或被新请求取代时取消，晚到的结果不写状态。识别自动上传晚一个宏任务再发（`setTimeout 0`）：开发模式 StrictMode 的「先卸载再挂载」在同一个任务里，第一次的定时器被清理撤掉，只发一次请求，不会为同一张照片烧两次名额。**手改特征的保存不取消**：那是用户明确的操作，离开页面也让它写完。
- **术语说明**：盘面表下的「十神、纳音是什么？」是原生 `<details>`（文案在 `result.chart.glossary`），不用脚本；补选特征的确认按钮写「补选这一项」，不再叫含糊的「添加」。
- **盘面下的说明只留引擎没说的**：到家日盘、只知年月、交节日，引擎的 `warnings` 与各柱的 `note` 已经说清「按什么起算、交节前后各是什么柱」，面板不再另写一段（`copy.result.chart.mode` 只剩「按出生日期起盘」一句）。新增一种盘面情形时先看引擎说了什么，再决定面板要不要补。
- **meta 描述单写**：输入页 `input.description`、关于页 `info.about.description`、免责页 `info.legal.description` 都是专为搜索摘要与分享预览写的一句（50 到 90 字，说这一页能做什么或讲了什么），不拿页面上的导语（`intro`、`lead`）凑数；`tests/t2/species-pages.test.tsx` 守卫字数与「不等于导语」。输入页等站内页没有专属 `og:image`：要带绝对地址就得读请求头，会把最常访问的输入页从静态变成按请求渲染，不值得；首页已有品牌图，结果页有自己的剪影卡。
- **404 页列出物种入口**：每个物种用自己的 `home.enter` 文案做入口，不写死「猫」。古籍条目页的 `title` 带书名（「喉珠腹镜（《猫苑》）」），`description` 是原文引文的前 80 字（逐字取自数据，不改写）。
- **开发时改了 `copy.json` 或它的 schema，要重启 dev**：`lib/species/registry.ts` 在进程内缓存物种包，热更新不会让它重读，页面会 500。
- **占位文字不降不透明度**：`.field-input::placeholder` 用 `paper-dim` 原色，降到 0.7 只剩 3.7 到 3.9:1，不过 WCAG 1.4.3。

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
