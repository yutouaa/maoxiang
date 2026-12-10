# 第三方代码与资源登记

复制进仓库的第三方代码或资源，在这里登记名称、许可、来源链接、固定提交。AGPL、GPL 的东西不用。
npm 依赖由 `package-lock.json` 锁版本，许可由 `npm run check:licenses` 在 CI 里扫描，不在此逐项列出。

| 名称 | 许可 | 来源 | 固定提交 | 取用范围 |
|---|---|---|---|---|
| ZhiMing（知命 · AI 算命） | MIT | 用户的 fork：<https://github.com/yutouaa/zhiming>（上游 <https://github.com/JinMXu/ZhiMing>） | `470558e`（fork 的 main，上游 v0.1.0 之后一次文档提交） | 构建配置的思路（`tsconfig.json`、`eslint.config.mjs`、`postcss.config.mjs`、`vitest.config.ts`）；`app/globals.css` 的古风主题（墨、宣纸、朱砂、金线）；`app/layout.tsx` 的骨架。**没有**导入塔罗、周易、姻缘、每日运势、八字（lunar-javascript 版）的任何代码，也没有导入 `lib/llm.ts`、`useReading`、`records` 等，毛相的模型适配、事件流、落库均重写。 |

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

## 字体

字体来自 `@expo-google-fonts/noto-serif-sc`（Noto Serif SC）与 `@expo-google-fonts/lxgw-wenkai-tc`（霞鹜文楷），字体本身为 SIL OFL-1.1。OFL 许可文本由 T6（字体管线）在使用子集字体时补入本文件。
