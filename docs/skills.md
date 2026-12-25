# 项目内置的开发 skill

仓库的 `.claude/skills/` 里放了几套 Claude Code 的 skill，所有线程开工时自动可用，用来在前端、代码质量、测试和安全上对照现成的规范做检查，不用各线程自己重新发明一遍。它们只是开发期的参考资料和脚本，**不进构建产物，不影响运行时**。

## 装了什么

| skill | 来源（固定提交） | 许可 | 什么时候用 |
|---|---|---|---|
| `frontend-design` | [anthropics/skills](https://github.com/anthropics/skills) `c82f95b` | Apache-2.0 | 做或改页面视觉前。里面有一份「生成式页面的常见套路」清单，当挑毛病的镜子用 |
| `webapp-testing` | 同上 | Apache-2.0 | 用 Playwright 起站、截图、看控制台、调试界面。`scripts/with_server.py` 管服务生命周期 |
| `ui-ux-pro-max` | [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) `8b1c526` | MIT | 查 UX 规则、配色、字体、图表、Next.js 栈的做法；按优先级（无障碍、触控、性能、排版、动效、表单、导航）逐类过一遍 |
| `web-design-guidelines` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) `18e8440` | MIT | 审查界面代码是否合规（无障碍、表单、动效、排版、图片、导航、触控、暗色、i18n），输出 `文件:行号` 形式的问题清单 |
| `react-best-practices` | 同上 | MIT | 写或审 React/Next 代码：消除请求瀑布、包体积、服务端性能、重渲染（共 70 条规则） |
| `composition-patterns` | 同上 | MIT | 组件拆分与组合：别堆布尔属性，用组合和上下文 |
| `react-view-transitions` | 同上 | MIT | 改页面转场、共享元素动画（`components/ui/PageTurn.tsx` 用了 React `ViewTransition`） |
| `security-audit` | [cloudflare/security-audit-skill](https://github.com/cloudflare/security-audit-skill) `ff8913c` | MIT | 安全审查：审一个改动（只用一个子代理），或整仓审查（几十个子代理，约一小时）。见下面「安全审查怎么跑」 |

许可文本随各 skill 目录放着（`LICENSE`、`LICENSE.txt`）；Vercel 仓库本身没有许可文件，许可以其 README 与各 skill 的 `license: MIT` 为准。登记见 `THIRD_PARTY_NOTICES.md`。

## 没装什么

- **部署类**（`deploy-to-vercel`、`vercel-cli-with-tokens`、`vercel-optimize`）：部署、上线、运维不在本项目范围（`AGENTS.md` 总则 10）。
- **`claude-api`**：项目走 OpenAI 兼容的中转站，不用 Anthropic SDK。
- **文档与办公类**（`docx`、`pdf`、`pptx`、`xlsx` 等）、**品牌与出图类**（`brand-guidelines`、`canvas-design`、`theme-factory` 等）、**`react-native-skills`**：和本项目无关。
- **`writing-guidelines`**：每次审查要联网取规则，而且针对英文文档。

## 采用规则：项目规则永远在 skill 之上

skill 给的是建议，不是命令。和 `AGENTS.md` 的硬规则冲突时，听硬规则：

- **不引入外域资源**（总则 4）。`ui-ux-pro-max` 的字体检索会给 Google Fonts 链接，一律不用；字体走 `npm run fonts:build` 的子集化流程，自托管。
- **视觉方向已定**：绛红花卷（浅藕粉绢底、绛红大色块、淡金描线、公版花卉草虫长卷、真实照片），色值见 `app/theme.css`，素材见 `docs/art.md`。用户否掉过墨底、青绿山水、代码画的插画和古画里的动物，不要再往回改。`ui-ux-pro-max` 的 `--design-system` 不采用；它的价值在 UX 规则、对比度和触控尺寸这些底线，不在换配色。`frontend-design` 的「套路清单」用来检查细节是否落了俗套，不用来推翻方向。
- **动效约定**见 `docs/frontend.md`：纯 CSS、不用动画库、尊重 `prefers-reduced-motion`。`ui-ux-pro-max` 里的 GSAP 预设不用。
- **客户端不带 zod**、**页面和组件里不写物种字面量**这些仓库自己的约束，`react-best-practices` 的建议也不能越过去。
- 查询里不要带生日、猫名等用户数据（总则 5）。

## 怎么用

在 Claude Code 里直接说要做什么，skill 会按描述自动触发；也可以点名，例如「用 web-design-guidelines 审一下 `components/input/`」。

`ui-ux-pro-max` 带一个检索脚本，纯 Python 3，没有依赖。Linux 和 macOS 用 `python3`，Windows 用 `python`（或 `py -3`）：

```
python3 .claude/skills/ui-ux-pro-max/scripts/search.py "form validation error" --domain ux
python3 .claude/skills/ui-ux-pro-max/scripts/search.py "image lazy loading suspense" --stack nextjs
```

`webapp-testing` 的脚本先跑 `--help`，不要上来读源码：

```
python3 .claude/skills/webapp-testing/scripts/with_server.py --help
```

### 安全审查怎么跑

`security-audit` 按问法选做法：

- **审一个改动**：说「审一下这个分支相对 main 的安全性」。改登录、点数、支付、上传、出图、限流或 CI 时，合并前跑一次。
- **整仓审查**：说「对整个仓库做安全审查」。它会先跑 `advise.cjs` 报出步骤、子代理数和用时，再开始。
- 审查只读代码。产物（计划、问题清单、基线）放在仓库外面，**不要提交**：里面写着还没修的问题。
- 查公开漏洞库那一步要连 `api.osv.dev`，容器默认连不上，用 `npm run check:audit` 代替。
- 审第三方开发资料没有意义，规划时加 `--exclude .claude/skills`。

## 怎么更新

重新从上游拷贝对应目录（不要带 `scripts/tests/`、`*.test.cjs`、`security-audit/examples/` 和 `__pycache__`；上游仓库根目录的 `LICENSE` 要放进 skill 目录），同时更新本页和 `THIRD_PARTY_NOTICES.md` 里的固定提交，单独一个提交。`.claude/skills/` 下的内容不要手改；要定制，写在本页的「采用规则」里。
