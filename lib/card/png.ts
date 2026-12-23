// 服务端出图的 PNG 编码（分享卡、og 图、品牌图、认定书、合盘图共用）。仅限服务端，浏览器端合成用 compose.ts 里自己的编码。
//
// 为什么不用 resvg 的 asPng()：它是 napi 同步调用，卡片约 90 毫秒、og 约 30 毫秒都压在主线程上，出图期间别的请求（包括
// 流式解读）跟着卡；压得也松，一张卡约 1.5 MB。sharp 的 toBuffer() 在 libuv 线程池里编码，不堵事件循环，体积小约 20%。
//
// 编码是无损的：解码后的像素与 asPng() 逐字节相同（tests/card/png.test.ts 固定这一点）。
// 注意不要往 png() 里加 effort、quality、colours 任何一项：sharp 看到它们会改走调色板量化，那是有损的，卡上眼睛的蓝色会丢。
// 压缩级别 3 是取舍后的值：级别 6 只多省 3 到 4% 体积，CPU 却翻倍；级别 1 不开自适应滤波，体积反而大一倍。
import sharp from 'sharp'

/** resvg 的 RenderedImage 里编码要用到的三项 */
export interface RawFrame {
  readonly width: number
  readonly height: number
  /** RGBA。这是 getter，每读一次就复制一整幅像素（卡片约 6.2 MB），所以只读一次 */
  readonly pixels: Buffer
}

/**
 * 把渲染出的像素编码成 PNG（RGB，无 alpha）。
 *
 * 丢掉 alpha 通道的前提是画面不透明：所有出图模板的根节点都有不透明的 backgroundColor（卡片主题的颜色在 schema 里限定为 #rrggbb），
 * 底图又铺满整个画布，所以 alpha 恒为 255，丢掉不改变任何像素，PNG 还少一个通道。tests/card/png.test.ts 对每种图都核对了这一点。
 *
 * 不调用 sharp.cache(false)：这些是一次性的原始像素，没有可复用的缓存，实测关掉只让 40 张之后的 RSS 少约 20 MB、CPU 无差别；
 * 而它是进程级设置，会连带改变照片清洗（lib/vision/sanitize.ts）那条链路的行为，为这点收益不值得。
 */
export async function encodePng(img: RawFrame): Promise<Buffer> {
  const { width, height } = img
  const pixels = img.pixels
  return sharp(pixels, { raw: { width, height, channels: 4 } })
    .removeAlpha()
    .png({ compressionLevel: 3, adaptiveFiltering: true })
    .toBuffer()
}
