# 在本机运行毛相

目标：在一台干净的 Windows 或 Linux 机器上，不要任何密钥，几分钟内把整站跑起来。

## 需要什么

- Node.js 22.13 或更高的 22.x（`node -v` 查看）。仓库里 `package.json` 的 `engines` 写死了这个范围，装 22 的 LTS 即可。
- npm 10（随 Node 22 自带）和 Git。
- 不需要数据库服务、Docker、云账号。数据库是 Node 自带的 SQLite，文件放在本机项目目录里。

## 第一次运行

PowerShell（Windows）和 bash（Linux、macOS）的命令是一样的：

```
git clone https://github.com/yutouaa/maoxiang.git
cd maoxiang
npm ci
npm run dev:mock
```

看到 `http://localhost:3000` 后，用浏览器打开它。

- `npm ci` 按锁文件装依赖，约 1 到 2 分钟。
- `npm run dev:mock` 第一次会先生成分享卡用的字体子集（约十几秒，只在输入变化时才重做），然后启动开发服务器。
- `dev:mock` 不需要任何密钥：模型调用换成内置的假模型，排盘、古籍匹配、分享卡出图都是真的代码在跑。
- 本机自己玩，假模型不花钱，所以 `dev:mock` 默认放开每日限额（`RATE_DAILY_*` 设为 0），反复试不会撞上 429；你自己设了环境变量就按你的。结果存在 `.data/maoxiang.db`（SQLite），删掉这个文件就是清空。
- 想换端口：`npm run dev:mock -- -p 3100`。端口被占用时脚本会直接告诉你。

## 走一遍主流程

打开首页，选「猫」，填名字、性别、出生日期（可以选一张照片，照片只在浏览器里处理），点「起盘 · 立三柱」。第一次会弹出手机号登录框：短信是假实现，填任意一个 11 位手机号，验证码打印在运行服务的终端里（用 `npm start` 生产模式时要在 `.env.local` 里写 `SMS_FAKE_ECHO=1` 才打印；不想登录就写 `AUTH_REQUIRE_LOGIN=0`）。结果页先出盘面，再自动识别照片、给出可修改的特征芯片，最后点「生成解读」，每一段都带依据标签（古籍或推演）。`dev:mock` 下看图和写作是假实现，文字是模板，但盘面、古籍条文、分享卡都是真代码在跑。

下面是 mock 模式自动截的图（`npm run docs:screenshots`；照片是脚本现画的示意图，不是真猫）：

| 桌面 | 手机 |
| --- | --- |
| ![首页](screenshots/desktop-01-home.jpg) | ![首页](screenshots/mobile-01-home.jpg) |
| ![输入页](screenshots/desktop-02-input.jpg) | ![输入页](screenshots/mobile-02-input.jpg) |
| ![盘面与特征](screenshots/desktop-03-chart-and-features.jpg) | ![盘面与特征](screenshots/mobile-03-chart-and-features.jpg) |
| ![解读](screenshots/desktop-04-reading.jpg) | ![解读](screenshots/mobile-04-reading.jpg) |
| ![分享位](screenshots/desktop-05-share-panel.jpg) | ![分享位](screenshots/mobile-05-share-panel.jpg) |

解读完成后结果页出现分享位：服务端出图（`GET /api/cat/card/<结果编号>.png`）是无照片版，输入页放过照片的话，浏览器里会把猫从照片里抠出来、放进卡上的画里（没抠成就直接放照片；不为此上传，见 [card-compose.md](card-compose.md)）。下面左边是服务端出的无照片版，右边是浏览器合成的带照片版（照片是示意图）：

| 无照片版（服务端） | 带照片版（浏览器合成） |
| --- | --- |
| ![无照片版分享卡](screenshots/share-card.png) | ![带照片版分享卡](screenshots/share-card-with-photo.png) |

## 接真实模型（可选）

开发期的模型走一个 OpenAI 兼容的中转站，地址和密钥从环境变量读，不写进仓库。

PowerShell：

```
Copy-Item .env.example .env.local
notepad .env.local
```

bash：

```
cp .env.example .env.local
${EDITOR:-nano} .env.local
```

在 `.env.local` 里把 `MODEL_MODE` 改成 `live`，再填 `LLM_BASE_URL`（基础地址不带 `/v1`）、`LLM_API_KEY`、`LLM_MODEL`。识别照片用的看图模型缺省沿用 `LLM_*`，需要单独指定时填 `VISION_*`。然后：

```
npm run dev
```

`.env.local` 已被 `.gitignore` 忽略。不要把密钥提交进仓库，也不要贴进文档、截图或日志。

可用的变量与含义见 `.env.example`；`npm run check:env` 会检查它与代码实际读取的变量是否一致。

## 常用命令

| 命令 | 做什么 |
| --- | --- |
| `npm run dev:mock` | 不要密钥，用假模型跑开发服务器 |
| `npm run dev` | 用 `.env.local` 里配置的模式跑开发服务器 |
| `npm run build` 然后 `npm start` | 生产构建与启动 |
| `npm test` | 单元测试（vitest） |
| `npm run lint`、`npm run typecheck` | 静态检查 |
| `npm run smoke -- --mode=dev` | 自动起一份 dev:mock，请求关键页面和接口，再关掉 |
| `npm run smoke -- --mode=start` | 同上，用生产构建（先 `npm run build`） |
| `npm run e2e` | 浏览器端到端测试（先 `npm run build`） |
| `npm run docs:screenshots` | mock 模式走一遍主流程并截图到 `docs/screenshots/`（先 `npm run build`） |
| `npm run credits -- 手机号 27` | 给登录过的账号加 27 点；不写数字就只看余额。解读一次用 10 点，新账号有 15 点 |
| `npm run check:env` | 检查 `.env.example` 与代码读取的环境变量是否一致 |
| `npm run fonts:build` | 手动重建分享卡字体（日常不用，启动时会自动检查） |

第一次跑 e2e 前要装浏览器：`npx playwright install chromium`。

## Windows 上的注意事项

- 脚本都是 Node 写的，不依赖 bash。命令里设环境变量请用 PowerShell 的写法：`$env:MODEL_MODE = "mock"`，不要用 `MODEL_MODE=mock npm run ...`。需要「不要密钥」的场景直接用 `npm run dev:mock`。
- 仓库统一用 LF 换行，古籍数据目录除外（保持原文件的 CRLF，见该目录的 `.gitattributes`）。克隆时不需要改 `core.autocrlf`。
- 杀毒软件实时扫描会让第一次 `npm ci` 和字体生成明显变慢，属于正常现象。
- 控制台里出现 `ExperimentalWarning: SQLite is an experimental feature` 是 Node 自带 SQLite 的提示，不影响使用。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| `当前 Node 是 …，需要 22.13 及以上的 22.x` | 安装 Node 22 LTS，重新打开终端 |
| `端口 3000 已被占用` | 换端口：`npm run dev:mock -- -p 3100` |
| 起盘时提示「点数不够」 | `npm run credits -- 手机号 27` 补点；或在 `.env.local` 里写 `CREDITS_ENABLED=0` 关掉 |
| `还没安装依赖` | 先运行 `npm ci` |
| 分享卡里有字显示成空白、提示字体缺字 | `npm run fonts:build`；仍然缺字说明新增了字符集之外的文案，把缺的字报给负责分享卡的线程 |
| `npm ci` 报 sharp 或 resvg 装不上 | 确认是 64 位 Node 22，网络能访问 npm 官方源；不要用 `--ignore-scripts` |

## 隐私

照片只在浏览器里处理：识别用的前处理在本机浏览器完成，把猫抠出来、换进画面和分享卡也只在浏览器里做，抠出来的图只存在这台设备上。服务端的数据库、文件和日志里不会有照片，也不会有生日明文。详见 [card-compose.md](card-compose.md)。
