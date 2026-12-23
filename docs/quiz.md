# 趣味人格测试与认定书

「看看你的猫是 i 猫还是 e 猫」：12 道二选一，出 16 型里的一型和一张认定书。不调模型、不落库、不要生日。页面在 `/{species}/quiz`，首页有入口。题目和称号是本站自编的趣味内容，页面与认定书都写明「仅供娱乐」，不使用任何人格测评机构的名称或认证标识。

## 数据

一切文字在 `species/<id>/quiz.json`，代码里不写。没有这个文件的物种就没有这项玩法（页面 404，首页无入口）。格式由 `lib/quiz/schema.ts` 校验：

- `axes` 四个维度，每个两端各一个字母；选第一项记前一个字母。带 `tags` 的那一维，胜出的标签用在结果页大字上（如「e 猫」）；起始页和首页入口的两张圆头像来自 `portraits.json` 的 `faces`。
- `questions` 每个维度的题数必须是单数，否则会平手，schema 直接拒绝。
- `types` 必须正好覆盖 16 个代号。
- `copy` 页面与认定书上的固定文字。

改完数据跑 `npm test`：会扫红线词（`prompts/redline.json`）、校验格式。新字会在 `fonts:ensure` 时进字体子集。

## 出图

`POST /api/{species}/quiz/card`，body `{ name?, answers: (0|1)[] }`，返回 1080×1440 PNG。服务端按答案重算结果；猫名过内容检查与字体过滤，只画进这张图，不落库、不进日志。限流：每个来源每分钟 20 张，全局同时 2 张；等名额的已有 16 个时回 503（`error.code` 为 `busy`，带 `Retry-After`），客户端中途断开的排队请求不再出图（回 499，没人读）。版式在 `lib/card/cert.ts`：绢地花卉长卷、绛红大标题、缠枝花边压着的红绫底板、金字称号和方印；底图 `lib/card/art/cert-bg.jpg` 由 `node scripts/art/card.mjs` 拼成。接口出的图中间没有猫，猫在浏览器里贴上去（`lib/card/compose.ts` 的 `composeCertificate`，摆法在 `lib/card/geometry.ts` 的 `CERT_SCENE`）：

- 默认是所选花色的照片，登记在 `species/<id>/portraits.json` 的 `certificate`（图在 `public/pets/<物种>/cert-*.webp`，摄影师署名自动出现在关于页）。
- 用户传了照片就换成他自己的猫：经 `components/art/own-pet.ts` 的 `swapPet` 在本机抠图并存在浏览器里，记下是哪只猫（起了名字就只给同名的那只用），可删；抠不干净时放进金线圆窗。照片不上传。
- 抠出来的图贴上去前做一遍柔化（`lib/card/soften.ts`：边缘向里羽化、下缘略淡、边上透一点底色），强弱在 `geometry.ts` 的 `SOFT`；合盘图用同一套。圆窗里的整张照片不处理。

## 页面样式

测试页和首页入口的样式单独放在 `components/quiz/quiz.css`，配色和织物用全站主题，不往 `app/globals.css` 里加。

## 登录开关

`QUIZ_REQUIRE_LOGIN=1`：要登录才能领认定书（答题和看结果不拦）；账号功能关闭（`AUTH_METHODS=none`）时不拦。缺省 0。没登录时结果页给一个登录按钮，弹的是账号模块的页内登录框，答过的题和名字都留着。
