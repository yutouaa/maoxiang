# 分享卡字体管线（T6-1）

## 一句话

分享卡用 satori 出图，而 satori **读不了 WOFF2**、渲染中文**必须显式传入字体**。所以字体在构建期从完整 TTF 裁成只含项目用字的子集：TTF 给服务端出图；网页宋体与楷体另走分片（见下面「网页字体」）。

## 字体与来源

| 用途 | 字体 | 源包（devDependencies，精确版本） | 许可 |
|---|---|---|---|
| 正文、引文、小字（`Song`） | Noto Serif SC Regular | `@expo-google-fonts/noto-serif-sc@0.4.4` | OFL-1.1 |
| 认定书的大字（`Song` 900） | Noto Serif SC Black | 同上 | OFL-1.1 |
| 标题、猫名、三柱、雅号（`Kai`） | 霞鹜文楷 Regular（简体版） | `@fontsource/lxgw-wenkai@5.3.1` | OFL-1.1 |

楷体源是 `@fontsource/lxgw-wenkai` 里那份**整套字形**的单个 woff2（文件名里叫 `latin-500`，实际是全部字形的 Regular）。satori 读不了 woff2，`subset-font` 能解开它并输出 TTF。注意 `@fontsource/*` 的多数包和 `lxgw-wenkai-webfont` 是按 unicode-range 切片的，没有整套字形，不能当源。

分享卡以前用的是 TC（繁体字形）版：它把「黄」画成「黃」、标点居中，放在简体引文里像改了字，所以换掉了。它缺《猫苑》里个别生僻字（如「繵」「騟」），缺的字渲染时回退到 Noto Serif。

## 字符集

| 名称 | 内容 | 用在 |
|---|---|---|
| `used` | `species/*/` 下 `copy.json`、`card.json`、`pack.json`、`features.json`、`lore/**`、`rules/**`，加上 `fixtures/**` 里所有字符串里的字 | 必须全部可渲染 |
| `body` | ASCII + 常用标点 + GB2312 一级字（3755）+ `used` | 正文字体 |
| `title` | `body` + GB2312 二级字（3008） | 标题字体 |

GB2312 一级字就是「3500 常用字」这条验收的落地：它不依赖任何外部字表，由 `TextDecoder('gb2312')` 现场生成。二级字也进标题字体，是因为猫名里的「橘、咪、喵」都在二级字里（第一版原型就因此渲染成了空白）。

猫名是用户输入，字符集不可能穷尽。服务端出图前会把字体里没有的字符（emoji、生僻字）过滤掉，见 `lib/card/text.ts`。

## 命令

```
npm run fonts:build    # 总是重建（约几秒到十几秒）
npm run fonts:check    # 覆盖率检查：缺字清单不为空则退出码 1
npm run fonts:ensure   # 输入没变就跳过，变了就重建，然后检查
```

`predev`、`prebuild`、`pretest` 都会跑 `fonts:ensure`，所以日常不需要手动执行。改了 `copy.json`、古籍或短语库后，下次 `npm run dev` / `build` / `test` 会自动重建；有字渲染不了会直接报错并列出文件和字。

输出（不进 git，由脚本生成）：

- `lib/card/fonts/*.ttf`：satori 用
- `lib/card/fonts/*.glyphs.txt`：每个字体实际覆盖的字符表，运行时用来过滤猫名
- `lib/card/fonts/manifest.json`：源包版本、源文件 SHA-256、输出体积、输入指纹
- `public/fonts/kai.css`、`song.css`、`kai-*.woff2`、`song-*.woff2`、`youran-*.woff2` 与许可文本：网页楷体、标题小楷的分片及其许可文本（OFL 要求随字体分发；小楷的授权说明在 `NOTICE-Xiaokai.txt`）

## 网页字体

全站两种字（`app/theme.css`）：毛笔小楷写标题、按钮、干支，楷体写正文、说明与古籍引文，不用系统黑体。`app/layout.tsx` 用 `<link>` 引 `public/fonts/song.css`、`kai.css`。

- **两种都只用常规粗细，标题靠大小、颜色和字距分层，不靠加粗。** 2026-12-23 用户看了自己电脑（一倍屏）上的截图说「感觉很硬」：思源宋体 SemiBold 横平竖直，霞鹜文楷的加粗那一份在一倍屏上笔锋糊掉，每一笔都成了一样粗的直杠。`body` 上写了 `font-synthesis-weight: none`，系统字体顶着的那一下也不会人工加粗。
- **比较字体时按一倍屏截图**（`deviceScaleFactor: 1`）。二倍图上笔锋清楚，看不出这个毛病。
- 都把本站自带的排在系统字体前面，各台设备看到的才一样。系统字体只在字体没下完时顶一下。
- **小楷由两款拼成。** 用户 2026-12-24 给了「宋仁宗内府小楷」（0.1 版），看过三种用法的对比图后选定「标题用它，正文用文楷，标题全是简体」。这个文件只有三千多个汉字，「猫」「咪」和地支「卯、戌、亥」都没有，有些字还画错了（「从」画成「以」、「汪」画成「迋」、「庆」画成「戾」），「说」是空白，许多简体字画成繁体。所以只收 `scripts/fonts/neifu-chars.txt` 里逐字看过的 1479 个，其余汉字由字形相近的「演示悠然小楷」补（字体栈里排第二），再没有的几个生僻字由文楷补。标题用字 606 个，334 个来自内府小楷。
- **换内府小楷的新版本时要重新核对**：把新字体的每个字和 GB2312 对照着看一遍（字形对不对、是不是简体），更新 `neifu-chars.txt`，换掉 `scripts/fonts/src/` 里的 TTF。没核对过的字不要加进去：猫名是用户随手填的，错字会直接出现在标题上。
- 两款小楷的字面只占字框六成，直接用比文楷小一大圈。构建时由 `scripts/fonts/fit.mjs` 放大（1.45、1.35 倍）、挪正，字宽统一成一个 em。悠然小楷的轮廓是描出来的，一个字有近七百个点，按千分之二 em 的容差精简，文件小六成，看不出差别。
- 标点、数字、字母和空格不由小楷出，由文楷出：行高和基线就跟着文楷（浏览器按「第一个区间里含空格的字体」定），按钮（小楷）和下拉（文楷）并排时，字才在同一条线上。Safari 不认 `ascent-override`，会差 1px 左右。
- 楷体的字面比黑体小一圈，所以小字、说明、正文是 14、15、17px，比常见的 12、14、16 大一点。全站只有一套字号，见 [frontend.md](frontend.md)「版式」。

| 面 | 字体 | 字重 | 用在 | 源 |
|---|---|---|---|---|
| `kai`（Maoxiang Kai） | 霞鹜文楷简体版，常规（包里记作 500） | 声明成 400 到 900（只此一个字重，浏览器不人工加粗） | 正文、说明、输入框、古籍引文 | `@fontsource/lxgw-wenkai@5.3.1`，OFL-1.1（分享卡用同一份） |
| `song`（Maoxiang Neifu） | 宋仁宗内府小楷 0.1 版 | 同上 | 标题、按钮、干支、猫名 | `scripts/fonts/src/SongRenzongNeifuXiaokai-0.1.ttf`，作者声明免费商用，用户提供并确认可商用 |
| `youran`（Maoxiang Youran） | 演示悠然小楷 | 同上 | 上一款不写的汉字 | `@fontpkg/slideyouran@1.0.0`，作者声明免费商用 |

`song` 是沿用的旧名（文件名、`--font-song`、样式类 `font-song`）。两款小楷的声明写在同一个 `song.css`，授权说明在 `lib/card/fonts/licenses/NOTICE-Xiaokai.txt`。

### 分片

`scripts/fonts/web.mjs` 按 unicode-range 把每个面切片，浏览器只下页面上真出现的那几片。每个面有若干「常用字集」（`sets`）和 rest 兜底。

小楷只写标题一类的短字，也按页面分，分法与楷体用同一份字表。两款各有同样的几片，大小写成「内府 + 悠然」：

| 片 | 内容 | 大小 |
|---|---|---|
| `title` | 干支五行，和标题用字里首页、起盘页也出现的字。首页和起盘页只要这一片 | 约 50 + 40 KB |
| `shared` | 标题用字里账号、关于、测验、出错页的字 | 约 23 + 29 KB |
| `result` | 结果页的标题用字，和没有归到哪一类页面的字；古籍两页的雅号里也有（玳瑁、银阴之类） | 约 16 + 28 KB |
| `lore` | 古籍两页的标题里另外用到的字：雅号、书名、门类，和没有雅号的条目的引文前 16 字（词条页 H1 用它当标题） | 约 27 + 35 KB |
| `rest-N` | 其余常用字（GB2312 一二级字）；猫名这类用户输入的字落到哪片下哪片 | 32 片每片约 11 KB，128 片每片约 16 KB |

楷体写正文，字多，按「哪些页面用到」分（`scripts/fonts/page-chars.mjs`）。一个字只进一份：

| 片 | 内容 | 大小 |
|---|---|---|
| `common` | ASCII 与标点、首页与起盘页的全部文案、首页竖排的古籍短句。每个页面都要，首页和起盘页只要这一片 | 约 88 KB |
| `shared` | 账号、合盘、出错页的字，和测验、结果、关于几类里至少两类都用的字 | 约 69 KB |
| `result`、`quiz`、`info` | 只有结果页、只有测验页、只有关于与免责等页用的字 | 约 34、11、16 KB |
| `reading` | 解读里常见而界面上没有的字：`reading-chars.txt`、短语库、相处小建议 | 约 93 KB |
| `lore` | 古籍引文、雅号，和词条页出处表里另外用到的字 | 约 63 KB |
| `rest-N` | 同小楷 | 96 片，每片约 16 KB |

`reading-chars.txt` 是评测录制（`tests/reading/eval/recordings`）里至少两份都出现过的字，重录评测之后跑 `node scripts/fonts/reading-chars.mjs` 更新，忘了跑测试会报。模型写出名单外的字也能显示，只是多下一小片 rest。

同一个 family 里区间重叠时后声明的优先，所以 css 里的顺序是 rest、再按 `sets` 的声明顺序（小楷是 lore 到 title，楷体是 lore 到 common），rest 片只写首尾区间，在字体源里没有的、和配置里写明不收的字（`accept`）那里断开；字体栈里前面的面已经写了的字（`taken`）不用断开。分片文件名带内容哈希、长期缓存。

页面上写死的字不能落到 rest。楷体的取字规则：每类页面从哪些文案、数据文件和源码里收字，写在 `page-chars.mjs` 的 `PAGES`，不限长度，注释里的字不收；加了新页面或新文案文件要补进去。标题用字的取字规则是（`web.mjs` 的 `CHAR_SOURCES.title`，再按页面分到 `title`、`shared`、`result`）

- `copy.json`、`features.json`、`pack.json`、`card.json`、`care.json`（结果页「相处小建议」卡的标题与印章）里 16 字以内的字符串；
- `app/`、`components/` 源码里 16 字以内的双引号字符串，和 16 字以内的 JSX 文本（可以跨行，上限别放大：放到 40 会把正文里的字白塞进标题片，正文用楷体，不需要）；
- `components/site.ts` 里所有双引号字符串，不限长度（`SITE_CLOSING` 有 17 字）；
- `lib/contracts/chart.ts` 的 `SEASON_STATES`（盘面「在月令中为「囚」」用标题字）；读不到那一行会直接报错；
- `web.mjs` 里的 `BASE`：标点、干支五行，和代码里拼出来、扫描扫不到的字（「貌」：降级解读与 mock 的小节标题「相貌与毛色」，在 `lib/platform/fallback-reading.ts`）。

`hepan.json`、`quiz.json` 不在标题用字的扫描里：它们的字只在合盘页、测验页用，这两页的生僻字走细 rest 片。哪天要给某个页面单独一片，在 `config.mjs` 给面加一个 `sets` 项就行（见下面）。

守卫：`tests/card/fonts.test.ts`（取字规则、分片、特性、哈希 css、配置驱动）与 `e2e/fonts.spec.ts`（真实页面只请求预期的分片：首页与 `/cat` 只要两款小楷的 `title` 和 `kai-common`，关于、免责、账号、404 再加 `shared` 或自己那一片，结果页要 `title`、`shared`、`result` 三组标题字；十二个生日的结果页没有 rest；生成解读后没有 rest；猫名只拉细 rest 片）。改了文案漏字，e2e 里会看到多出来的 `rest` 片。

### 子集保留的排版特性

每一片都用白名单 `WEB_KEEP_FEATURES`（`config.mjs`）：`kern ccmp locl liga clig calt rlig rclt mark mkmk vert vrt2 vkrn halt vhal chws vchw`。subset-font 默认保留全部 GSUB 特性的闭包，会把 `aalt`、`fwid`、`hwid`、`pwid`、`dlig` 等备用字形（ASCII 的全角、半角、比例宽度形）一起带进来，title 片多出约 30 KB，而站内没有用到它们。`vert`、`vrt2` 管竖排（首页与古籍词条页的竖排文字），`halt`、`vhal`、`chws`、`vchw` 管标点挤压，别删；不要用 `noLayoutClosure`，会丢竖排形。

代价：`app/`、`components/` 的 css 与 tsx 里不能用 `font-variant-east-asian`、`font-feature-settings`（含驼峰写法），否则对应特性（`pwid`、`fwid`、`palt` 等）在网页字体里已经没有了。`tests/card/fonts.test.ts` 有守卫；真要用，先把特性加到白名单里。分享卡用的 TTF（satori）不受影响。

### 标点挤压

两个全角标点挨在一起（「载：「」「（阳），」）时，中间会空出整整一个字宽，行里像断开了一截。按《中文排版需求》，前一个标点应当收掉自己空着的那半个字宽。霞鹜文楷没有带这份数据（`halt`、`chws`、`kern` 都没有），浏览器就不会收，所以构建时由 `scripts/fonts/squeeze.mjs` 给它补一张字距表（GPOS 的 `kern`）：前一个减 0.5em，标点挨着字的不动，只管横排。用 `kern` 不用 `chws`，是因为各家浏览器默认都开字距，`chws` 目前只有 Chrome 认。

在 `config.mjs` 里给面写 `squeeze: 0.5` 打开，现在只有写标点的文楷开着；`kai-common` 因此多 96 字节。换字体源后如果报「GPOS 里已经有规则」，说明新字体自己带了字距，先看它有没有标点挤压，有就把 `squeeze` 去掉。分享卡用的 TTF 不受影响。

### css 的内容哈希与缓存

`song.css`、`kai.css` 是渲染阻塞的 `<link>`。文件名固定而内容会变，所以 `app/layout.tsx` 读 `public/fonts/<名>.css`，取内容 sha256 的前 8 位，href 写成 `/fonts/song.css?v=<哈希>`；`next.config.ts` 给带 `?v=` 的 `/fonts/(kai|song).css` 设 `public, max-age=31536000, immutable`，和 woff2 一个道理：内容变了地址就变。回访时不用再为它们等一个 304 往返。读不到文件时 href 退回不带参数的地址，这种请求不带 immutable，照旧每次核对。

生产环境算一次留着；开发服务器每次渲染都重新读，字体重建后不用重启。新增 css 文件（`config.mjs` 里面的 `css` 路径换了）要把名字加进 `app/layout.tsx` 的 `FONT_CSS`，`tests/card/fonts.test.ts` 会核对 layout 与配置一一对应。

### 配置驱动：怎么加一个字体面或字重

`scripts/fonts/config.mjs` 的 `WEB_FACES` 是唯一的清单，每一项是一个面：

```js
{
  id: 'kai-medium',            // 文件名前缀 <id>-<片名>.<哈希>.woff2，全局唯一
  family: 'Maoxiang Kai',      // 同一个 family 可以有多个字重，写进同一个 css
  weight: '500',
  pkg: '@fontsource/lxgw-wenkai', file: 'files/…woff2', licenseFile: 'LICENSE',   // 字体源
  css: path.join(WEB_DIR, 'kai.css'), license: path.join(WEB_DIR, 'OFL-LXGWWenKai.txt'),
  sets: [                      // 常用字集，声明靠后的优先；同一个字只留在最后一个含它的集里
    { name: 'body', source: (ctx) => readMyCharList(ctx.root) },   // 来源可以是函数（ctx.root 是仓库根）
    { name: 'title', source: 'title' },                           // 也可以是 web.mjs 的 CHAR_SOURCES 里的名字（title-common、lore）
  ],
  restBlocks: 24,              // 其余字平均切几片兜底；0 是不要兜底
  // squeeze: 0.5,             // 可选，标点挤压：两个全角标点挨着时前一个收掉多少（见「标点挤压」）
  // spaceIn: 'title',         // 可选，空格放进哪一片：写正文的面要放，行高与基线才由这个字体定，不随系统字体变
  // keepFeatures: [...],      // 可选，缺省用 WEB_KEEP_FEATURES
}
```

加面、加字重、给某个面换常用字集，都只改 `config.mjs`，不改 `web.mjs`、`build.mjs`、`ensure.mjs`；常用字集的字、`restBlocks`、特性白名单都会进输入指纹，改了下次 `fonts:ensure` 自动重建。要点：

- 每个字重都要自己覆盖全部字（常用字集加 rest）：浏览器通常是先按字重选中一个面，这个面里没有的字会落到 `font-family` 里后面的字体，而不是去别的字重里找。
- 要加新的 css 文件，同时改 `app/layout.tsx` 的 `FONT_CSS`，以及 `next.config.ts` 里字体 css 那条缓存规则的 `source`（现在是 `/fonts/:name(kai|song).css`）。
- `web.mjs`、`page-chars.mjs`、`fit.mjs`、`squeeze.mjs` 的代码和取字规则（`BASE`、`SHORT`、`PAGES`、扫描方式）改了，不会进输入指纹，要同时改 `PIPELINE_VERSION`，否则 `fonts:ensure` 会沿用旧产物。
- `tests/card/fonts.test.ts` 里有一条用临时配置出两个字重的测试，证明加面不用改 `web.mjs`。

## 许可

三种字体都是 SIL OFL 1.1，可嵌入、可子集化、可商用，不得单独出售字体本身。许可全文在 `lib/card/fonts/licenses/`，已登记到 `THIRD_PARTY_NOTICES`。字体的版权行里没有声明保留字体名（Reserved Font Name），所以子集化不要求改名。
