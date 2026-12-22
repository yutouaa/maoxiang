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
- 推理在单线程 worker 里，之后用导向滤波把边缘贴回毛发，清掉零碎，边缘去掉旧背景的颜色。
- 运行时文件由 `npm run cutout:ensure` 从 `node_modules` 复制（`dev`、`build`、`e2e`、`dev:mock` 会自动跑）。
- `u2netp.onnx` 的 sha256：`309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8`。
- 换模型或运行时版本时，把目录名 `v1` 换掉（该目录按一年缓存发）。

## 什么时候退回整张照片

判断在 `matte.ts` 的 `isGoodMatte`：主体太小或几乎占满、半透明像素太多、碎成几块、头顶被照片边缘切掉、身体从两侧出画。
下载加推理超过 45 秒、浏览器不支持 WebAssembly 或 Worker，也走退路。

## 安全与隐私

- 页面的内容安全策略不变。只有 `/pet-cutout/` 下的响应多了 `'wasm-unsafe-eval'`，专用 worker 用自己脚本上的策略。
- 抠好的图存在浏览器的 IndexedDB（库名 `pet-cutout`，按物种各一张）。**接入页面时要同时改“照片不保存”一类的文案**，并给出删除入口。
- `tests/pet-cutout/guard.test.ts` 扫描源码，不许出现网络与日志调用。
