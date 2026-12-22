# 分享卡出图路由、OG 图与分享页 meta（T6-5）

## 接口

| 请求 | 返回 |
|---|---|
| `GET /api/<species>/card/<id>.png` | 主卡 PNG，1080×1440 |
| `GET /api/<species>/card/<id>.og.png` | 链接预览图 PNG，1200×630 |
| `GET /api/brand/og.png` | 首页的链接预览图（品牌图）PNG，1200×630；不依赖任何结果，进程内只渲一次，ETag 是内容指纹，`Cache-Control: public, max-age=86400` |

路由文件是 `app/api/[species]/card/[id]/route.ts`：Next 的动态段不支持 `[id].png` 这种带后缀的写法，所以 `[id]` 接到的是 `abc123.png`，由 `lib/card/handler.ts` 去掉后缀、校验编号（8 到 64 位字母数字下划线连字符）。

返回头：`Content-Type: image/png`、`ETag`、`Cache-Control: public, max-age=3600`（没配 `SITE_URL` 时二维码域名取自请求头，改为 `private`）、`Content-Disposition: inline`、`X-Card-Cache: HIT|MISS`。

| 情形 | 响应 |
|---|---|
| 物种未知、编号不合法、结果不存在或已删除 | 404，中文纯文本 |
| 带 `If-None-Match` 且与当前 ETag 相同 | 304，不渲染，不占限流额度 |
| 同一 IP 一分钟内真渲染超过 30 次 | 429 + `Retry-After` |
| 渲染抛错 | 500，中文提示；日志只记错误类型，不记名字、引文 |

## 缓存键

指纹 = SHA-256(模板版本 + 契约版本 + 变体 + 整个 `CardModel`)。ETag 与进程内 LRU 缓存（64 张）都用它：

- 同一份数据第二次请求命中缓存，不再渲染（测试里断言 `render` 只被调用一次）；
- 解读刚生成完、用户改了特征，`CardModel` 变了，指纹变了，不会拿到旧图；
- 改了版式要把 `CARD_TEMPLATE_VERSION` 加一，所有旧缓存与浏览器里的 ETag 随之失效。

## 取数

路由文件 `app/api/[species]/card/[id]/route.ts` 里的 `loadRecord` 通过运行时单例取数：`getRuntime().orchestrator.getRecord(species, id)`，拿到的是和结果页同一份 `ReadingRecord`（不含生日，也没有照片，库里本来就没有）。记录不存在、已过期、已删除，或物种不存在，都回 404；其他异常照常往外抛。

`tests/card/handler.test.ts` 用注入的假数据覆盖了全部路由逻辑（处理器只依赖 `loadRecord` 这一个函数），所以路由文件里的接线只有这几行。

## 分享页 meta

结果页的 `generateMetadata` 调 `buildShareMetadata({ origin, species, id, title, description, siteName })`（`lib/card/meta.ts`）：

- `og:image` 指向 `.../card/<id>.og.png`（绝对地址，1200×630）；
- `twitter:card = summary_large_image`；
- `robots: noindex`（结果链接匿名、不可猜，也不让搜索引擎收录）。

绝对地址用 `lib/card/origin.ts` 的 `resolveOrigin(headers)`：优先读环境变量 `SITE_URL`，没配就取请求的 Host（只接受合法主机名，防止 Host 头里夹带内容进二维码）。二维码内容是 `<origin>/<species>/r/<id>`，只带结果编号，不带生日。

## 限流与并发

`lib/card/limit.ts`：按 IP 的滑动窗口（只统计缓存未命中的真渲染），外加全局同时最多 2 个渲染，防止一批冷请求把单核打满。这是出图路由自己的保护；站点级的 IP 日限与日预算由 T1-4 负责。

**同一张图的并发冷请求共用一次渲染**：渲染中的图按指纹登记在 `deps.inflight`，后到的同指纹请求直接等它的结果，既不再排一次渲染，也不占限流额度；渲染失败时等着的请求一起得到 500，登记随即清掉，不缓存失败，下一次请求重新渲。

限流用的 IP 与接口层同一套取法（`lib/platform/client-address.ts`：`X-Forwarded-For` 从右往左数 `TRUSTED_PROXY_HOPS` 项，不取最左一项），见 `docs/platform.md`。

## 首页品牌图与 robots

首页 `app/page.tsx` 的 `generateMetadata` 用 `lib/card/brand-meta.ts` 给出 `og:image`（指向 `/api/brand/og.png`，绝对地址同样由 `resolveOrigin` 得出）。图由 `lib/card/brand.ts` 用与分享卡同一套字体、配色渲染（墨底、金色双框、金箔「毛相」、站点标语取自 `components/site.ts`、朱砂印章）。因为要读请求头拼绝对地址，首页从静态变成了按请求渲染（`ƒ`）；`generateMetadata` 里不能做 I/O，`next.config.ts` 里的 `htmlLimitedBots` 依赖这一点。

`app/robots.ts`：页面都能抓，`/api/` 不让抓，只放行两类 og:image 目标（`/api/*/card/` 与 `/api/brand/og.png`），因为预览爬虫遵守 robots.txt。结果页**不**在 robots 里禁：它带 `noindex`，爬虫得抓得到页面才读得到这个标记。
