# 分享卡：浏览器端照片合成与分享面板（T6-7）

宠物照片只在用户的浏览器里画到分享卡上。服务端出的卡片永远是「无照片版」，不含任何照片；带照片的版本只存在于这一个浏览器标签页的内存里（抠好的图另存在本机，见 [art.md](art.md)）。

## 规则

1. 照片不上传：合成照片全程不发网络请求（e2e 里断网也能合成，并且统计请求数为 0）。把抠好的图放进画里时，只从本站取两张底图。
2. 照片不落盘、不进日志：`lib/card/compose.ts` 不调用 `fetch`、`XMLHttpRequest`、`localStorage`、`console`，`tests/card/compose-guard.test.ts` 用静态扫描守着这一点。
3. 面板不调用 `fetch`：服务端卡片用 `<img>` 加载，照片用 `createImageBitmap` 解码。
4. 任意方向、任意尺寸的照片都输出 1080×1440 的 PNG：EXIF 方向 1 到 8 都会转正，窄长、超大、极小的照片都按「铺满窗口」裁切。
5. 合成失败（照片坏了、浏览器不支持）时回到无照片版，并给出提示，不白屏。

## 合成过程（`lib/card/compose.ts`）

服务端出的模板图在照片窗口位置留了一块「孔位」（金边内侧，`PHOTO_HOLE`）。合成分三步，都画在同一张 1080×1440 的画布上：

1. 把服务端模板图画满整张画布。
2. 用 `destination-out` 把孔位抠成透明。
3. 用 `destination-over` 把照片画在最底层，铺满窗口（`coverCrop`，纵向焦点 0.42，偏上，宠物的脸通常在画面上半部，可用 `focusY` 调整），并裁成圆角矩形，边缘压在金边下面。

这样金边、圆角和照片的接缝都由模板决定，合成端不用重复画边框。

```ts
import { composeCardWithPhoto } from '@/lib/card/compose'

const blob = await composeCardWithPhoto({ template: templateImage, photo: photoBlob }) // image/png，1080×1440
```

失败时抛 `ComposeError`，`message` 是中文，可以直接展示；`code` 为 `decode`、`canvas`、`encode` 之一。

## 挂载分享面板（给 T2 的结果页）

```tsx
import { ShareCardPanel } from '@/components/share'

<ShareCardPanel species={species} id={id} pet={ownPet} photo={photoBlob} />
```

| 属性 | 类型 | 说明 |
| --- | --- | --- |
| `species` | `string` | 物种编号，拼出卡片地址 `/api/{species}/card/{id}.png` |
| `id` | `string` | 结果编号 |
| `pet` | `PetCutout \| null` | 可选。这台设备上存着的自家那只（`components/art/own-pet.ts` 的 `useOwnPet`）。抠好的图优先于 `photo`：坐进窗口的画里（`lib/card/scene.ts`）；没抠成的方形照片在没有 `photo` 时铺满窗口 |
| `photo` | `Blob \| null` | 可选。T2-2 前处理后的照片。不传或为 `null` 时只显示无照片版 |
| `labels` | `Partial<ShareLabels>` | 可选。覆盖默认文案（页面文案归各物种的 `copy.json`） |
| `className` | `string` | 可选 |

面板是客户端组件，不能在服务端组件里读照片；`photo` 由结果页的客户端部分从 T2-2 的前处理结果里传入。面板里提供：保存（下载文件名 `maoxiang-<id>.png`）、分享（浏览器支持文件分享时才出现）、剪影与照片版切换。微信内置浏览器会多一行「长按图片保存」的提示。

测试用的 `data-testid`：`share-card-panel`、`share-card-image`（其 `data-composed` 为 `true` 表示当前显示的是合成图）。

## 分享页 meta

结果页的 `generateMetadata` 里用 `buildShareMetadata`，OG 图指向 `/api/{species}/card/{id}.og.png`（1200×630，同样是无照片版）：

```ts
import { buildShareMetadata } from '@/lib/card/meta'
import { resolveOrigin } from '@/lib/card/origin'

export async function generateMetadata({ params }) {
  const { species, id } = await params
  return buildShareMetadata({ origin: resolveOrigin(await headers()), species, id, title, description, siteName })
}
```

## 怎么测

```
npm run build
PLAYWRIGHT_CHROMIUM_EXECUTABLE=<Chromium 路径> npx playwright test e2e/share-card.spec.ts
```

Windows 上不设 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 即可，用 Playwright 自带的浏览器。`e2e/share-card.spec.ts` 覆盖：

- EXIF 八个方向，转正后四个象限的颜色与 sharp 自动转正的结果一致；
- 4000×3000、3000×4000、300×1200、1200×300、64×64、1×1、2×5000 等尺寸，窗口铺满，窗口外的像素与模板一致；
- 合成期间零请求、断网可用、坏图给出「无法解码」；
- 面板：加载、放上照片、切回剪影、合成失败回退、保存链接，全程只有 GET 请求。

测试入口脚本由 `e2e/support/bundle.ts` 用 esbuild 在内存里打包，不落盘。脚本跑在 Playwright 拦截返回的空白页上（同一个域名，响应头带线上真实的 CSP），不依赖应用页面，也不会被页面自己的水合和跳转冲掉。
