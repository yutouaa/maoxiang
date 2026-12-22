# 分享卡字体管线（T6-1）

## 一句话

分享卡用 satori 出图，而 satori **读不了 WOFF2**、渲染中文**必须显式传入字体**。所以字体在构建期从完整 TTF 裁成只含项目用字的子集：TTF 给服务端出图；网页楷体另走分片（见下面「网页楷体」）。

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
- `public/fonts/kai.css`、`kai-*.woff2` 与 `OFL-LXGWWenKai.txt`：网页楷体分片及其许可文本（OFL 要求随字体分发）

## 网页楷体

安卓和不少手机没有系统楷体，`--font-kai` 在系统字体之后接了本站的 `"Maoxiang Kai"`（`app/globals.css`），`app/layout.tsx` 用 `<link>` 引 `public/fonts/kai.css`。装了系统楷体的设备不下载任何字体文件。

源字体与分享卡是同一份简体版霞鹜文楷（devDependency `@fontsource/lxgw-wenkai@5.3.1`，OFL-1.1）。

`scripts/fonts/web.mjs` 按 unicode-range 切片，浏览器只下页面上真出现的那几片：

| 片 | 内容 | 大小（约） |
|---|---|---|
| `kai-title` | 短文案与页面里直接写的中文、干支五行、ASCII 与标点 | 140 KB |
| `kai-lore` | 古籍引文与雅号另外用到的字 | 100 KB |
| `kai-rest-0…23` | 其余常用字（猫名等用户输入） | 每片 60 到 90 KB |

同一个 family 里区间重叠时后声明的优先，所以 `kai.css` 里的顺序是 rest、lore、title，rest 片只写首尾区间。分片文件名带内容哈希、长期缓存；`kai.css` 每次核对。

## 许可

两个字体都是 SIL OFL 1.1，可嵌入、可子集化、可商用，不得单独出售字体本身。许可全文在 `lib/card/fonts/licenses/`，已登记到 `THIRD_PARTY_NOTICES`。字体的版权行里没有声明保留字体名（Reserved Font Name），所以子集化不要求改名。
