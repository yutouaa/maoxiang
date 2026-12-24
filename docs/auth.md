# 账号（lib/auth）

手机号验证码登录。起盘、照片识别和生成解读要先登录（见「哪些动作要先登录」）；首页、输入页、古籍页、分享出去的结果页与分享卡不用。短信通道目前是假实现，真实通道的申请与接入不在代码范围内。

## 选型与许可

登录用 [Better Auth](https://github.com/better-auth/better-auth) 1.7.30（**MIT**，12-15 在 npm 与仓库 LICENSE 上核实；它的 21 个依赖包许可全是 MIT，`npm run check:licenses` 通过）。选它的理由：自带 `node:sqlite` 适配器（直接传我们已有的 `DatabaseSync`，不引原生依赖）、手机号插件（验证码生成、过期、错误次数上限、一次性消耗）、会话 cookie 的签名与续期。遥测默认关，仍显式关掉。

**不把它的 HTTP 处理器挂出去。** 它自带几十个接口（密码登录、改号码、密码重置……），我们只用服务端 API（`auth.api.*`），自己写四个路由。暴露面就是下表这四个，别的路径不存在（e2e 守着）。

| 接口 | 作用 |
|---|---|
| `GET /api/auth/session` | 当前登录状态。未登录、账号功能关闭都是 200（`user` 为 `null`） |
| `POST /api/auth/send-code` `{ phone }` | 发验证码。不透露号码有没有注册过 |
| `POST /api/auth/verify` `{ phone, code }` | 校验并登录，没有账号就顺带注册。会话在 HttpOnly cookie 里，响应体不含令牌，也不含完整号码 |
| `POST /api/auth/sign-out` | 退出，服务端作废会话 |

错误体与结果接口同形 `{ error: { code, message } }`，码表在 `lib/auth/errors.ts`（账号接口自己的约定，不进 `lib/contracts`）；`message` 是中文，可直接展示。路径与响应类型在 `lib/auth/api-paths.ts`，不依赖 zod，浏览器端可以放心引。

## 登录方式可插拔

`AUTH_METHODS` 列出开启的方式（目前只有 `phone`）。每种方式贡献一组 Better Auth 插件（`lib/auth/service.ts` 的 `buildPlugins`）。加一种方式 = 在 `lib/auth/config.ts` 的 `AUTH_METHOD_IDS` 加一项、在 `buildPlugins` 加一支、加它自己的路由。用户 12-15 已选定手机号验证码，微信扫码与微信内授权不做。

短信发送是接口（`lib/auth/sms.ts` 的 `SmsSender`），现在只有 `fake`：不联网。验证码只会出现在显式开启的开发用途里：服务端终端（`SMS_FAKE_ECHO`，非 production 默认开）、文件（`SMS_FAKE_OUTBOX`，e2e 用）、测试里传入的内存数组；结构化日志里没有。以后接真实通道，写一个实现 `SmsSender` 的文件、在 `SMS_PROVIDER` 里加一项即可。

## 哪些动作要先登录

用户 12-22 定：起盘和照片识别要先登录。账号功能开着时（`AUTH_METHODS` 非空），下面三个接口没登录返回 401 `unauthorized`，跨站来的请求返回 403（`lib/platform/auth-http.ts` 的 `userIdForAction`）：

| 接口 | 动作 |
|---|---|
| `POST /api/{species}/readings` | 起盘 |
| `POST /api/{species}/readings/{id}/photo` | 照片识别 |
| `POST /api/{species}/readings/{id}/reading` | 生成解读 |

余额不够一次解读时，起盘和生成解读返回 402，见 [credits.md](credits.md)。

读记录（分享链接）、分享卡、凭删除凭证删除都不要求登录；手改面相带着删除凭证也不用登录，没有凭证（换了设备）就要登录。`AUTH_REQUIRE_LOGIN=0` 关掉这道闸（冒烟、截图与大部分 e2e 这样跑）。

页面上不跳转：输入页与结果页收到 `unauthorized` 就在原地弹出登录框（`components/account/LoginDialog.tsx`），登录完接着做刚才那件事，填过的内容与选好的照片都还在。别的页面要用同一个框：收到 `ApiError.code === "unauthorized"` 时渲染 `<LoginDialog onSignedIn={重试} onClose={收起} />`，注意放在 `<form>` 外面（框里自己有表单）。

本机用生产模式（`npm start`）跑时，假短信默认不把验证码打到终端，要设 `SMS_FAKE_ECHO=1`；不设的话获取验证码会直接报「短信暂时发不出去」，登录不了也就起不了盘（启动日志里有 `sms.fake_silent` 提醒）。

## 结果归属与认领匿名结果

每条结果都有编号加删除凭证（凭证存在本机 localStorage）；`readings.owner_id` 为空的是匿名结果（要求登录之前生成的，或关掉登录要求、账号功能时生成的）。两条路把结果归到账号名下：

1. **登录后新建**：`POST /api/{species}/readings` 带着会话 cookie 时，结果顺带记在账号名下。跨站来的请求（`Origin` 对不上）一律当匿名，别的网站借不了你的 cookie 往你的账号里塞东西。
2. **认领本机已有的匿名结果**：`POST /api/account/claim`，请求体 `{ items: [{ species, id, deleteToken }] }`（一次最多 20 条，与本机最多记 20 条一致）。服务端比对删除凭证的哈希（定长比较），对上了才把 `owner_id` 设成当前账号。每条各自给结果：
   - `claimed` 认领成功；`already` 本来就是我的（重复认领不报错）；
   - `taken` 凭证对但已经归了别的账号（凭证外泄时先到先得，后来者认领不走）；
   - `gone` 找不到、已过期、物种不认识或凭证不对——**不区分**，免得被拿来探测哪些编号存在。
   认领是 `UPDATE … WHERE owner_id IS NULL`，两个账号同时认领同一条只有一个能成。

登录后的其它接口：`GET /api/account/readings`（我的结果，新的在前，最多 100 条，只有编号、物种、状态、名字、创建与到期时间，不含生日、盘面和解读）；`DELETE /api/account/readings/{species}/{id}`（删我名下的一条，**不需要**删除凭证，换了设备也能删，只能删自己的）。三个接口都要登录（401），写操作只认同源（403）。

草稿只有起盘的人能动：传照片、手改面相、生成解读都核对结果在不在当前账号名下，不在就看有没有带删除凭证，都没有是 403。凭证在同一台设备上换了账号也有效（它本来就能删掉整份结果），点数从当前登录的账号扣。

不变的部分：结果页与分享链接仍然凭编号就能看，不要求登录；原来的「凭删除凭证删除」照旧可用；结果的保留期（`RETENTION_DAYS`，缺省 180 天）对名下的结果同样生效，到期自动清理，列表里也不再出现。**账号名下的结果要不要保留更久，是产品决定，这里没有改。**

注销账号时 `user` 行被删，名下的结果随外键级联一并删除（`readings.owner_id … ON DELETE CASCADE`，迁移 5），点数流水也一样；只留下领过新账号赠送的手机号哈希。

## 账号页（`/account`）

页面本身是静态的（`app/account/page.tsx`，`noindex`），登录状态由浏览器端向 `GET /api/auth/session` 问（会话在 HttpOnly cookie 里，页面读不到），所以每次进来都先问一次。五种画面（`components/account/AccountView.tsx`）：

| 状态 | 画面 |
|---|---|
| 正在问 | 墨滴加载态 |
| 问失败（断网、服务出错） | 错误提示加「重试」 |
| 账号功能关闭（`AUTH_METHODS` 为空） | 说明「暂未开放，不登录也可以照常使用」，并给各物种的入口 |
| 未登录 | `LoginForm`：先填手机号拿验证码，再填验证码；没有账号会顺带创建，页面不区分登录与注册 |
| 已登录 | `SignedIn`：打码后的手机号、退出登录、注销账号（两步确认，写明「名下所有结果一并删除，无法恢复」），下面是点数（开着时，见 [credits.md](credits.md)）与「我的结果」 |

登录表单的细节：号码在浏览器里先校验格式（与服务端同一个 `normalizePhone`）；验证码框 `autocomplete="one-time-code"`、只留数字、粘贴带空格的「123 456」也行；「重新获取」按服务端给的 `resendAfterSec` 倒计时，倒计时中按钮是 `aria-disabled`（保留键盘焦点）；服务端回冷却类的 429（`Retry-After` ≤ 60 秒）时，页面直接带用户去填验证码，而不是停在第一步对着一个不动的按钮；验证码错了或失效，输入框清空并保持焦点，次数用完或过期要重新获取。号码只在内存里，页面上只出现打码形态。

「我的结果」（`MyReadings.tsx`）：列表（名字、物种、生成日、保留至、已解读／未生成解读，物种名取自各物种的文案，页面代码里不写物种名）、「查看」进结果页、「删除」行内两步确认（不需要删除凭证）。**本机有登录前生成、还没收进账号的结果**时，列表上方出现「收进账号」：把本机记着的（`maoxiang.readings.v1`）发给认领接口。认领前先按服务端的校验规则筛掉形状不对的条目（一批一起校验，一条坏数据会让整批 400）；认领后「过期或已删除」的条目在本机清掉；「已在别的账号名下」的只记进跳过清单（`maoxiang.claim-skip.v1`）、不再提示，本机记录保留（结果页靠它认出这台设备起过的盘）；成功收入的条目本机仍留着凭证，结果页上原来的「凭凭证删除」照旧可用。

浏览器端的代码（`components/account/`）只从 `lib/auth/api-paths`、`lib/auth/phone` 取常量与类型，不带 zod、Better Auth 与 node 内置模块，`tests/t2/client-bundle.test.ts` 守着。

## 数据与隐私

- 表在 `lib/auth/schema.ts`（迁移 3、4，迁移 5 给 `readings` 加 `owner_id`）：`user`、`session`、`account`、`verification`，外加 `app_secrets`（没配 `AUTH_SECRET` 时服务自己生成的会话密钥，只有一行）与 `auth_events`（防刷事件，见下）。结构由 `tests/auth/schema.test.ts` 对照 Better Auth 自己生成的迁移逐列核对，升级它导致表结构变化时测试会报。
- 手机号明文存在 `user.phoneNumber`（登录必须），注销账号时随用户行一起删（会话、凭据级联）。邮箱列是 Better Auth 要求非空，填的占位 `u-<号码哈希前 24 位>@phone.invalid`，不含号码。
- 会话不记 IP 与 UA（`session.create` 钩子清空，`disableIpTracking` 打开）；验证码的标识在库里存哈希；验证码本身 5 分钟过期、输错 3 次作废、用过即删。
- 日志里只有打码的号码（138****8000），没有验证码、令牌、cookie（脱敏键表加了 phone、otp、secret、cookie 等）。
- 响应体不含会话令牌：它只在 `maoxiang.session_token` cookie 里，`HttpOnly`、`SameSite=Lax`；`SITE_URL` 是 https 开头、或请求经 https 进来（`X-Forwarded-Proto`）时带 `Secure`。
- 站内的「免责声明与隐私说明」（`species/<id>/copy.json` 的 `info.legal`，`retention` 与 `local` 两节）已写明：起盘与照片识别要先登录、保存手机号用来登录与发验证码、登录后的结果记在账号名下、注销连同名下结果一并删除（只留领过点数赠送的标记）、登录后浏览器多一个登录 cookie。**接入真实短信通道时要再补一句「验证码经短信服务商发送」**（现在是假发送器，不出站）。
- 会话令牌在 `session.token` 里是明文（Better Auth 的设计）；拿到库文件就等于拿到所有登录态，库文件的保护与结果记录同级。

## 安全约定

- 写操作（发码、校验、退出）要求 `Content-Type: application/json`、请求体不超过 2 KB，并检查来源：`Origin` 的主机必须是站点自己（`SITE_URL`，或请求头里的 `Host` / `X-Forwarded-Host`；不拿 Next 拼出的请求地址比，`next start -H 127.0.0.1` 时它是 localhost），没有 `Origin` 时 `Sec-Fetch-Site: cross-site` 也拒绝（`lib/platform/auth-http.ts`）。
- Better Auth 自带的限流关掉了：限流用我们自己的同一套可信代理地址（`TRUSTED_PROXY_HOPS`）与同一个库，不另开一套。发验证码的防刷见下一节。
- `AUTH_SECRET` 显式配置时优先；换了密钥，旧 cookie 全部失效，领过点数赠送的手机号哈希也对不上了（见 [credits.md](credits.md)）。不设时密钥自动生成并和账号数据同库，只适合本机：`SITE_URL` 是 https 时必须显式设置，否则启动失败。

## 短信防刷（`lib/auth/sms-guard.ts`）

短信花钱，也会骚扰别人。发验证码之前要过下面几道闸，**按顺序查，任何一道不过就拒绝、不记账**（429、`Retry-After`、中文提示）；都过了才记一笔，记账在真正发送之前，所以通道发送失败也不退这一笔，不能靠「让发送失败」绕过限流。判断与记账是同一段同步代码，同进程内不会有两个请求交错着都放行。

| 顺序 | 闸 | 缺省 | 防什么 |
|---|---|---|---|
| 1 | 冷却：同一个号码两次发码的最小间隔 | 60 秒 | 连点、脚本狂发 |
| 2 | 号码日限：同一个号码每天（上海日历日）最多几条 | 8 条 | 骚扰某一个号码 |
| 3 | 来源小时限：同一个来源每小时最多几条 | 10 条 | 单一来源的突发 |
| 4 | 来源日限：同一个来源每天最多几条 | 30 条 | 同上，更长的窗口 |
| 5 | 换号限：同一个来源每天最多给几个不同号码发码（给用过的号码再发不算新号码） | 5 个 | 一个来源轮着刷别人的号码（典型的短信盗刷） |
| 6 | 全站预算：全站每天最多几条，用完当天不再发，次日零点恢复 | 2000 条 | 花钱的熔断，分布式来源也烧不穿 |

校验这一头：同一个来源每小时最多校验 60 次（`AUTH_VERIFY_PER_CLIENT_HOURLY`），防止拿一个来源去扫很多号码的验证码；单个验证码输错 3 次作废（Better Auth），再要新码就得回到上面的发码闸，所以一个号码一天最多试 8 × 3 = 24 次、验证码是 6 位，猜中概率约 0.0024%。格式不对的校验请求在进闸之前就被拒，不占次数。

「来源」是 `lib/platform/client-address.ts` 取到的可信代理地址的哈希（`TRUSTED_PROXY_HOPS`，见 platform.md）。没有代理、客户端直连时这个头由客户端自己写，来源级的几道闸只能防误用，防不了对抗；号码日限、冷却与全站预算不依赖来源，仍然有效。`TRUSTED_PROXY_HOPS=0` 时所有请求共用一个来源，来源级的闸等于全站限额，本机试用够了，别带去有多个真实用户的地方。

各项都用 0 关闭（冷却 0 是不冷却）。事件落在 `auth_events` 表（迁移 4）：号码只存 HMAC 哈希（密钥是会话密钥），库里没有号码明文；保留两天，由定时清理（`housekeep`）顺带清掉，同时清掉过期的验证码与会话。被拒时日志写 `auth.send_denied`（只有原因与等待秒数，没有号码）。

**没做的**：人机验证（验证码图、滑块、工作量证明）。上面几道闸能把花费封顶、把骚扰限在每号每天 8 条，但封不住「用大量来源把当天的全站预算烧光、让正常用户当天收不到验证码」。要防这个，下一步是在发码前加一道人机验证；候选是自托管的 ALTCHA（工作量证明，不依赖外域，MIT，接入前按总则 8 查许可）。接真实短信通道之前建议先做。

## 环境变量

| 变量 | 缺省 | 含义 |
|---|---|---|
| `AUTH_METHODS` | `phone` | 开启的登录方式，逗号分隔；`none` 或留空关闭账号功能 |
| `AUTH_REQUIRE_LOGIN` | 1 | 起盘、照片识别、生成解读要先登录；0 为不登录也能用 |
| `AUTH_SECRET` | 自动生成存库 | 会话签名密钥，至少 32 个字符；`SITE_URL` 是 https 时必填 |
| `AUTH_SESSION_DAYS` | 30 | 登录有效天数（1 到 365） |
| `SMS_COOLDOWN_SEC`、`SMS_PER_PHONE_DAILY`、`SMS_PER_CLIENT_HOURLY`、`SMS_PER_CLIENT_DAILY`、`SMS_CLIENT_PHONES_DAILY`、`SMS_DAILY_BUDGET`、`AUTH_VERIFY_PER_CLIENT_HOURLY` | 60、8、10、30、5、2000、60 | 短信防刷的各道闸，见上一节；0 为不限 |
| `SMS_PROVIDER` | `fake` | 短信通道，目前只有 `fake` |
| `SMS_FAKE_ECHO` | 非 production 为 1 | 假短信把验证码打印到服务端终端 |
| `SMS_FAKE_OUTBOX` | - | 假短信把验证码追加写到这个文件，e2e 用 |
| `SITE_URL` | 取请求地址 | 站点地址（与分享卡共用）；https 开头时 cookie 带 `Secure`。没设时二维码域名取请求头，分享卡图只让浏览器缓存 |

## 本机怎么登录

`npm run dev:mock`，打开账号页（`/account`，页头右上角的「账号」），输入任意 `1[3-9]` 开头的 11 位号码，验证码会打印在运行 `dev:mock` 的终端里（`[假短信·仅开发用] 发给 138****8000 的验证码：123456`）。生产构建（`npm run build && npm start`）默认不回显，要试就加 `SMS_FAKE_ECHO=1`（Windows PowerShell：`$env:SMS_FAKE_ECHO="1"; npm start`）。

## 测试

- `tests/auth/phone.test.ts`、`config.test.ts`：号码规范化与打码、配置校验。
- `tests/auth/schema.test.ts`：表结构与 Better Auth 迁移一致、外键级联。
- `tests/auth/sms-guard.test.ts`：每一道闸的边界（冷却倒计时不被拒绝顺延、窗口滑动、次日恢复、被拒不记账、不限）、号码只存哈希、接到接口后的 429 与 `Retry-After`、发送失败也占额度、清理。
- `tests/auth/ownership.test.ts`：登录后创建归属、认领的每种结果（成功、重复、被别人占、gone）、未登录与跨站、请求体校验、换设备删除；`tests/store.test.ts` 里两种存储的归属行为约定与账号注销级联、老库升级。
- `tests/auth/login.test.ts`：整条链路、错误码、过期（假时钟）、请求体与来源检查、关闭状态、短信失败、隐私（库与日志）、密钥持久与更换。
- `tests/auth/same-origin.test.ts`：来源检查（Origin 对 Host、SITE_URL、X-Forwarded-Host，不看请求地址）。
- `tests/auth/account-ui.test.tsx`：账号页的展示小函数与服务端骨架、路由占位（没有物种 id 与站点级路由同名）。
- `tests/auth/login-gate.test.ts`、`e2e/login-gate.spec.ts`：先登录的那道闸——三个接口的 401 与 403、原地弹框、登录后接着起盘与生成、取消后内容还在、分享链接不用登录。e2e 起两台服务器，只有这个文件跑在开着闸的那台（端口加 1）。
- `e2e/account.spec.ts`：浏览器里的真实流程——登录、刷新、退出、错误提示、冷却倒计时、收进账号并逐条删除、登录后新建自动归属、注销；手机排版与 axe 扫描走 `e2e/support/walkthrough.ts` 里的账号页状态。
- `e2e/auth-api.spec.ts`：生产构建上走真实 HTTP，守着「错误不会变 500」「冷却的 429 带 Retry-After」「别的路径不存在」。
