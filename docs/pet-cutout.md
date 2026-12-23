# 浏览器里抠出上传的宠物

用户传了照片后，首页、结果页、分享卡、认定书里的默认猫换成他自己的。抠图全程在浏览器里做，照片和抠出的图都不为此上传。

## 接口（`components/pet-cutout`）

```ts
usePetCutout(species): PetCutout | null        // 本机存着的那张；服务端渲染和没有时为 null
makePetCutout(species, file): Promise<PetCutout | null>  // 抠图并存在本机；不抛异常
removePetCutout(species): Promise<void>        // 删除

interface PetCutout { url: string; width: number; height: number; kind: 'cutout' | 'photo' }
```

- `cutout`：透明底 PNG，已裁到主体外框，按底边对齐摆放。
- `photo`：模型跑不了或抠得不好时的退路，方形照片，放进圆窗。
- 返回 `null`：照片读不出来，或处理期间又选了别的照片、点了删除。

## 怎么做的

- 模型 `u2netp`（4.4 MB，Apache-2.0），运行时 `onnxruntime-web` 的 wasm 版（MIT）。选它们的原因：可商用、手机跑得动。
- 文件都在本站 `public/pet-cutout/v1/`，第一次抠图时才下载（约 20 MB，压缩传输约 8 MB），首屏不加载。
- 推理在单线程 worker（`public/pet-cutout/v1/worker.js`）里，闲 15 秒就关掉还内存（推理线程在的时候，渲染进程多占约 370 MB）；再换照片要重建会话，多 1 到 2 秒（模型和运行时走 HTTP 缓存）。
- 推理之后用导向滤波把边缘贴回毛发，清掉零碎，边缘去掉旧背景的颜色，再按外框裁出主体。这一段全是浮点数组运算（1280×960 的照片原生约 0.4 秒，手机上翻几倍），**不在主线程做**：`matte.ts` 的 `postprocess` 是不碰 DOM 的纯函数，`post.worker.ts` 在另一个 worker 里调它，主线程（`make.ts`）只做 `getImageData` 和 `putImageData`，像素用 transferable 交接。worker 由 `new Worker(new URL('./post.worker.ts', import.meta.url))` 创建，Turbopack 会把它打成同源的 `/_next/static/chunks/turbopack-worker-*.js`，页面的内容安全策略不用放宽。每次抠图开一个（推理还在跑时就开始加载）、用完就关；它起不来、报错、30 秒没回音，`post.ts` 就在主线程用同一个 `postprocess` 算（输出逐位相同，只是会卡一下）。
- **后处理的输出要逐位不变**：`tests/pet-cutout/post.test.ts` 用固定的假照片和蒙版断言外框与像素哈希（期望值来自搬动之前的写法），并断言线程路径与退路逐字节相同。改这段数学要连同期望值一起改，并在 PR 里说明为什么画面会变。
- 抠图的顺序：先抠，抠不成（模型跑不了、超时、蒙版不合格）才裁方形退路，抠成时不做多余的一份 JPEG。
- 运行时文件由 `npm run cutout:ensure` 从 `node_modules` 复制（`dev`、`build`、`e2e`、`dev:mock` 会自动跑）。
- `u2netp.onnx` 的 sha256：`309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8`。
- 换模型或运行时版本时，把目录名 `v1` 换掉（该目录按一年缓存发）。

## 什么时候退回整张照片

判断在 `matte.ts` 的 `isGoodMatte`：主体太小或几乎占满、半透明像素太多、碎成几块、头顶被照片边缘切掉、身体从两侧出画。
下载加推理超过 45 秒、浏览器不支持 WebAssembly 或 Worker，也走退路。

## 安全与隐私

- 页面的内容安全策略不变。只有 `/pet-cutout/` 下的响应多了 `'wasm-unsafe-eval'`，专用 worker 用自己脚本上的策略。
- 抠好的图存在浏览器的 IndexedDB（库名 `pet-cutout`，按物种各一张）。**接入页面时要同时改“照片不保存”一类的文案**，并给出删除入口。
- 没用过抠图的访客不碰这个库：`localStorage` 的 `maoxiang.own-pet.stored` 是三态标志（没有这个键 → 不知道；`'1'` → 库里有图；`'0'` → 一张都没有）。读的时候：标志是 `'0'` 就不打开库；没有标志就先问 `indexedDB.databases()` 有没有这个库（不会建库；老浏览器没有这个方法就照旧打开），没有库直接记 `'0'`，有库（老访客早先被建过空库）就打开读一次，按库里一共有几张记 `'1'` 或 `'0'`。`save()` 在写库**之前**先记 `'1'`，`drop()` 删到一张不剩才记 `'0'`。直接往库里写数据的代码（比如 e2e 的 `saveOwnPet`）要同时写标志。别的标签页存了图，本标签页已经读过的不会自己更新，和以前一样，刷新后读到。
- `tests/pet-cutout/guard.test.ts` 扫描源码，不许出现网络与日志调用。
