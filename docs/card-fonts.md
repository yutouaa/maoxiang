# 分享卡字体管线（T6-1）

## 一句话

分享卡用 satori 出图，而 satori **读不了 WOFF2**、渲染中文**必须显式传入字体**。所以字体在构建期从完整 TTF 裁成只含项目用字的子集：TTF 给服务端出图，WOFF2 给网页标题。

## 字体与来源

| 用途 | 字体 | 源包（devDependencies，精确版本） | 许可 |
|---|---|---|---|
| 正文、引文、小字（`Song`） | Noto Serif SC Regular | `@expo-google-fonts/noto-serif-sc@0.4.4` | OFL-1.1 |
| 标题、猫名、三柱（`Kai`） | 霞鹜文楷 TC Regular | `@expo-google-fonts/lxgw-wenkai-tc@0.4.3` | OFL-1.1 |

为什么不用 `@fontsource/*` 和 `lxgw-wenkai-webfont`：它们只带按 unicode-range 切开的 woff/woff2 切片，没有完整 TTF，satori 没法直接用（2026-12-10 逐包核对）。`@expo-google-fonts/*` 里是完整静态 TTF。

霞鹜文楷用的是 TC（繁体字形）版，因为只有它在 npm 上有完整 TTF；简体字也都有，只是个别异体字形按台湾标准。它缺《猫苑》里的「繵」「騟」两个字，渲染时自动回退到 Noto Serif。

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
- `public/fonts/LXGWWenKaiTC-Title.woff2` 与 `OFL-LXGWWenKaiTC.txt`：网页标题字体及其许可文本（OFL 要求随字体分发）

## 许可

两个字体都是 SIL OFL 1.1，可嵌入、可子集化、可商用，不得单独出售字体本身。许可全文在 `lib/card/fonts/licenses/`，已登记到 `THIRD_PARTY_NOTICES`。字体的版权行里没有声明保留字体名（Reserved Font Name），所以子集化不要求改名。
