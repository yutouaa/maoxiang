# 毛相 · 开发约定（所有线程先读）

## 这不是你熟悉的 Next.js

本项目用 Next.js 16（App Router）。API、约定、文件结构可能与你的训练数据不同：路由参数 `params` 是 Promise，`middleware` 改名 `proxy`，等等。写代码前先读 `node_modules/next/dist/docs/` 里对应的指南，注意弃用提示。

## 项目是什么

对标青囊（qingnang.cc）的宠物命理站。第一版只做猫：生日三柱（无时柱）+ 照片面相 + 古籍依据解读。**物种（species）是一等字段**，以后加狗只补数据和配置，不改主流程。范围只含代码、测试、文档，不涉及部署、服务器、域名、备案。

核心原则：**事实由代码给出，模型只措辞。** 排盘、特征枚举、古籍匹配全是确定性代码；引文由代码按编号插入，模型只写占位符 `〔引:id〕`，不得输出引文原文。

## 必读文档

- 契约与事件流：`docs/contracts.md`（以 `lib/contracts` 的代码为准）
- 目录归属、分支与 PR 规则：`docs/architecture.md`
- 古籍数据：`species/cat/lore/README.md`
- 开发 skill（设计、React/Next 性能、Web 规范、Playwright 调试）：`docs/skills.md`。skill 的建议不能越过本文件的硬规则，比如不引入外域字体。

## 硬规则

1. **契约优先**：代码只依赖 `lib/contracts`；开发用 `fixtures/`，不等别的线程。改契约提带 `contract` 标签的 PR，只由 T1 合并。
2. **不写物种字面量**：`lib/` 和 `app/api/` 里不出现猫、狗、cat、dog，一律走 `getSpeciesPack(species)`。`npm test` 里有守卫。
3. **只改自己名下的目录**（见 `.github/CODEOWNERS`）。需要别的线程配合就提 issue。
4. **不引入外域资源**：字体、CDN、统计脚本一律不要；浏览器端请求只能到本域名（CSP 和 e2e 会拦）。
5. **不把密钥、原图、生日明文写进仓库或日志**。模型配置只从环境变量读（`LLM_*`、`VISION_*`、`MODEL_MODE`），本地用 `.env.local`（已被忽略），模板见 `.env.example`。不要把密钥值回显到终端或文档。
6. **不改古籍 JSON 里的 `quote`**，数据文件一个字不动；改数据要单独提交并更新 `SHA256SUMS`。
7. **不跳过、不隔离失败的测试。**
8. **第三方代码或资源**要在 `THIRD_PARTY_NOTICES.md` 登记；AGPL、GPL 不用。
9. **跨平台**：用户在 Windows 上本地运行。脚本用 Node 写（`.mjs`），不写 bash 专用语法；路径用 `node:path`；换行符按 `.gitattributes`（仓库统一 LF，古籍数据目录除外）。
10. **只做代码**：部署、上线、运维、备案相关的一切不在范围内，不要设计，不要提议。
11. **网络**：容器只能访问放行的域名。连不上某个主机时，把被拒的主机名报告给用户，不要换镜像站或绕路。

## 常用命令

```
npm ci                 # 安装（Node 22，npm 10 即可）
npm run lint           # ESLint
npm run typecheck      # next typegen + tsc
npm test               # vitest
npm run build          # next build
npm run e2e            # Playwright（需先 build；容器里用 PLAYWRIGHT_CHROMIUM_EXECUTABLE 指向预装的 Chromium）
npm run check:secrets  # 密钥扫描
npm run check:licenses # 依赖许可扫描
npm run check:audit    # 依赖安全扫描（npm audit，生产依赖 high 及以上失败）
npm run check:external # 外域静态检测
```

`package.json` 的依赖段由 T1 一次装全并锁版本；其他线程不要改与己无关的行。需要新依赖，在 PR 里说明理由与许可。
`dev:mock`、`fonts:build`、`fonts:check` 三个脚本名留给 T6，不要占用。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
