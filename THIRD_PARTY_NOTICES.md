# 第三方代码与资源登记

复制进仓库的第三方代码或资源，在这里登记名称、许可、来源链接、固定提交。AGPL、GPL 的东西不用。
npm 依赖由 `package-lock.json` 锁版本，许可由 `npm run check:licenses` 在 CI 里扫描，不在此逐项列出。

| 名称 | 许可 | 来源 | 固定提交 | 取用范围 |
|---|---|---|---|---|
| ZhiMing（知命 · AI 算命） | MIT | 用户的 fork：<https://github.com/yutouaa/zhiming>（上游 <https://github.com/JinMXu/ZhiMing>） | `470558e`（fork 的 main，上游 v0.1.0 之后一次文档提交） | 构建配置的思路（`tsconfig.json`、`eslint.config.mjs`、`postcss.config.mjs`、`vitest.config.ts`）；`app/globals.css` 的古风主题（墨、宣纸、朱砂、金线）；`app/layout.tsx` 的骨架。**没有**导入塔罗、周易、姻缘、每日运势、八字（lunar-javascript 版）的任何代码，也没有导入 `lib/llm.ts`、`useReading`、`records` 等，毛相的模型适配、事件流、落库均重写。 |
| Anthropic skills：`frontend-design`、`webapp-testing` | Apache-2.0 | <https://github.com/anthropics/skills> | `c82f95bc9d46711013adb11f692bcd915f559ce0` | 整个 skill 目录原样放进 `.claude/skills/`，许可文本在各目录的 `LICENSE.txt`。开发期参考资料，不进构建产物。见 `docs/skills.md` |
| Vercel agent-skills：`react-best-practices`、`composition-patterns`、`react-view-transitions`、`web-design-guidelines` | MIT | <https://github.com/vercel-labs/agent-skills> | `18e8440f8e9eebe072fe1617bf19af957e942a97` | 同上放进 `.claude/skills/`。上游仓库没有单独的许可文件，许可以其 README（`MIT`）和各 skill 的 `license: MIT` 为准 |
| UI UX Pro Max：`ui-ux-pro-max` | MIT | <https://github.com/nextlevelbuilder/ui-ux-pro-max-skill> | `8b1c52645dde6310ec1e2635b26ee59cd54a28c1` | 取 `.claude/skills/ui-ux-pro-max/` 的 `SKILL.md`、`data/`、`references/` 和 `scripts/*.py`（不含 `scripts/tests/`），许可文本在 `.claude/skills/ui-ux-pro-max/LICENSE`。数据里的字体与图标目录只是检索用的元数据，不会被复制进站点 |
| Cloudflare security-audit-skill：`security-audit` | MIT，Copyright (c) 2025-2026 Cloudflare, Inc. | <https://github.com/cloudflare/security-audit-skill> | `ff8913ca900023b4b50b7d0db54fb9c321d7d29f` | 取 `skills/security-audit/`，去掉 `*.test.cjs` 和 `examples/`，放进 `.claude/skills/`，许可文本在同目录 `LICENSE`。开发期工具，不进构建产物。见 `docs/skills.md` |
| U²-Net 的小模型 `u2netp`（ONNX 转换版） | Apache-2.0（模型与代码）；npm 打包层 MIT | <https://github.com/xuebinqin/U-2-Net>，文件取自 npm 包 `@rmbg/model-u2netp` | `0.0.1`，sha256 见 `docs/pet-cutout.md` | `public/pet-cutout/v1/u2netp.onnx`（分片拼回原文件），许可文本在同目录 `LICENSE-u2net.txt`。浏览器里抠图用 |
| onnxruntime-web 运行时 | MIT，Copyright (c) Microsoft Corporation | <https://github.com/microsoft/onnxruntime> | npm `1.31.1` | 构建时从 `node_modules` 复制三个文件到 `public/pet-cutout/v1/`（不进 git），随站点发给浏览器 |

## ZhiMing 的许可全文

```
MIT License

Copyright (c) 2026 JinMXu

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 古籍数据

`species/cat/lore/` 的结构化数据抽取自殆知阁古代文献库的《猫苑》《猫乘》文本。底本没有授权声明，当前只在开发期使用，不提交全文。授权核查记录见 `species/cat/lore/07-授权核查.md`。

## 画面与照片

处理办法与用在哪里见 `docs/art.md`。

公版藏品（CC0，史密森尼学会开放藏品，图片取自 `smithsonian-open-access` 公开存储桶）：

| 藏品 | 馆藏页 | 图片编号 | 取用与改动 |
|---|---|---|---|
| Flowers, plants, and insects（中国，约 1500–1600 年代；弗利尔 F1909.237） | <https://asia.si.edu/object/F1909.237/> | `FS-7460_35` | `public/art/scroll-*.webp`、`foreground.webp`：调浅绢色、续了左边一截空绢、擦掉一只蚂蚱、裁切 |
| 织锦（库珀·休伊特） | <https://collection.cooperhewitt.org/view/objects/asitem/id/5685> | `CHSDM-1216E4B371382-000001` | `public/art/brocade.webp`：取一条花边，拼成左右无缝 |
| 暗花红绫（库珀·休伊特） | <https://collection.cooperhewitt.org/view/objects/asitem/id/137692> | `CHSDM-560C0F2AEBBB2-000001` | `public/art/damask.webp`：压暗、拼成四边无缝 |

照片（CC BY 2.0，<https://creativecommons.org/licenses/by/2.0/>；取自 Google Open Images 数据集，许可以数据集的标注为准）：

| 作者 | 原图 | 取用 | 改动 |
|---|---|---|---|
| GillyBerlin | <https://www.flickr.com/photos/gillyberlin/12053182365> | `public/pets/cat/` 下的 `black-longhair-v2.webp` | 抠图、调色、重新编码透明度 |
| Keith Kissel | <https://www.flickr.com/photos/kakissel/5524798189> | `public/pets/cat/` 下的 `white-odd-eyed-v2.webp` | 抠图、缩小、重新编码透明度 |
| Roham Sheikholeslami | <https://www.flickr.com/photos/roham/14462013485> | `public/pets/cat/` 下的 `ginger-white-kitten-v2.webp` | 抠图、缩小、重新编码透明度 |
| Joseph SARDIN | <https://www.flickr.com/photos/14328577@N08/3631887014> | `public/pets/cat/` 下的 `ginger-kitten-v2.webp` | 抠图、裁掉脚下、缩小、重新编码透明度 |
| Shogo.M | <https://www.flickr.com/photos/25371883@N06/8832790104> | `public/pets/cat/` 下的 `calico-white-v2.webp`、`calico-face.webp` | 抠图、缩小、重新编码透明度 |
| ObjektivKRAFT | <https://www.flickr.com/photos/objektivkraft/4587233493> | `public/pets/cat/` 下的 `tuxedo-v2.webp`、`tuxedo-face.webp` | 抠图、缩小、重新编码透明度 |
| 白士 李 | <https://www.flickr.com/photos/pslee999/12748312783> | `public/pets/cat/` 下的 `silver-tabby-v2.webp` | 抠图、缩小、重新编码透明度 |
| Monica R. | <https://www.flickr.com/photos/monica_r/9372235876> | `public/pets/cat/` 下的 `cert-orange-v2.webp`（认定书） | 抠图、调色、缩小、重新编码透明度 |
| Alan Turkus | <https://www.flickr.com/photos/aturkus/280362827> | `public/pets/cat/` 下的 `cert-calico-v2.webp`（认定书） | 抠图、调色、缩小、重新编码透明度 |
| wagwagwoolly | <https://www.flickr.com/photos/26469640@N03/14837586462> | `public/pets/cat/` 下的 `cert-tabby-v2.webp`（认定书） | 抠图、调色、缩小、重新编码透明度 |
| Jackie | <https://www.flickr.com/photos/sis/39064580> | `public/pets/cat/` 下的 `cert-orangewhite-v2.webp`（认定书） | 抠图、调色、缩小、重新编码透明度 |
| ObjektivKRAFT | <https://www.flickr.com/photos/objektivkraft/4587233493> | `public/pets/cat/` 下的 `cert-blackwhite-v2.webp`（认定书） | 抠图、调色、缩小、重新编码透明度 |
| Alisha Vargas | <https://www.flickr.com/photos/alishav/3905493123> | `public/pets/cat/` 下的 `cert-black-v2.webp`（认定书） | 抠图、调色、缩小、重新编码透明度 |
| Keith Kissel | <https://www.flickr.com/photos/kakissel/5524798189> | `public/pets/cat/` 下的 `cert-white-v2.webp`（认定书） | 抠图、调色、缩小、重新编码透明度 |
| MiGowa | <https://www.flickr.com/photos/31265723@N04/13949948072> | `public/pets/cat/` 下的 `cert-gray-v2.webp`（认定书） | 抠图、调色、缩小、重新编码透明度 |

`lib/card/art/` 与 `species/cat/assets/card/` 的底图由上面这些素材拼成（`scripts/art/card.mjs`）。

## 字体

| 名称 | 许可 | 来源 | 取用范围 |
|---|---|---|---|
| Noto Serif SC（思源宋体） | SIL OFL-1.1 | npm 包 `@expo-google-fonts/noto-serif-sc@0.4.4`（Google Fonts 收录版本） | Regular、SemiBold、Black 在构建期裁成项目用字子集 TTF 供服务端 satori 出图 |
| 霞鹜文楷（LXGW WenKai） | SIL OFL-1.1 | npm 包 `@fontsource/lxgw-wenkai@5.3.1`（上游 <https://github.com/lxgw/LxgwWenKai> v1.311） | 构建期按 unicode-range 裁成多片 WOFF2 供网页显示正文与古籍引文（旁附 OFL 文本 `public/fonts/OFL-LXGWWenKai.txt`），并裁成项目用字子集 TTF 供服务端 satori 出图 |
| 宋仁宗内府小楷（Version 0.1，润植家艺术工作室） | 作者声明免费商用，不是开源许可。字体版权栏原文：「润植家艺术工作室（可关注公众号免费商用)」 | 用户 2026-12-24 提供的字体文件，并确认可商用；存为 `scripts/fonts/src/SongRenzongNeifuXiaokai-0.1.ttf` | 构建期取核对过的 1479 个字，调大小与位置后裁成多片 WOFF2，供网页显示标题、按钮与干支；旁附说明 `public/fonts/NOTICE-Xiaokai.txt` |
| 演示悠然小楷（人生哥 × 孟祥媛） | 作者声明免费商用，不是开源许可：「献给全社会永久免费使用，包括商用」（<https://www.zishuai.com/freefonts/3521.html>），用途含网站 | npm 包 `@fontpkg/slideyouran@1.0.0` | 同上，补前一款没有的和画错的汉字；构建时精简了轮廓上的点 |

两款小楷的授权说明都没有提到裁剪子集和转格式；本站只把裁好的分片随网页下发，不单独提供字体下载。

Noto Serif SC 与霞鹜文楷：子集化与转格式是 OFL 允许的修改；两种字体的版权行都没有声明保留字体名（Reserved Font Name），子集不需要改名。字体管线见 `docs/card-fonts.md`。完整许可文本也在 `lib/card/fonts/licenses/`。

版权声明：

- Noto Serif SC：Copyright 2012 Google Inc. All Rights Reserved.
- 宋仁宗内府小楷：润植家艺术工作室（<http://www.runzhijia.art>），设计：杨柳
- 演示悠然小楷：Copyright © 2020 by keynoteart x mengxiangyuan x QiuyePPT. All rights reserved.
- 霞鹜文楷：Copyright 2021-2023 LXGW (<https://github.com/lxgw/LxgwWenKai>)；Copyright 2020 The Klee Project Authors (<https://github.com/fontworks-fonts/Klee>)

SIL Open Font License 1.1 全文（Noto Serif SC 与霞鹜文楷相同）：

```
-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font
creation efforts of academic and linguistic communities, and to
provide a free and open framework in which fonts may be shared and
improved in partnership with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply to
any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software
components as distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to,
deleting, or substituting -- in part or in whole -- any of the
components of the Original Version, by changing formats or by porting
the Font Software to a new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed,
modify, redistribute, and sell modified and unmodified copies of the
Font Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components, in
Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the
corresponding Copyright Holder. This restriction only applies to the
primary font name as presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created using
the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```
