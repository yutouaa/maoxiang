// 品牌图请求的核心逻辑：算指纹、条件请求、进程内缓存、渲染。
// 路由文件（app/api/brand/og.png/route.ts）只是把真实依赖传进来，这里的依赖都可注入，所以不起服务就能测。
// 与 handler.ts（结果卡）的区别：品牌图是固定的一张，没有取数、没有限流；
// 缓存只有一格，存的是「进行中的 Promise」，所以冷启动时同时来多少请求都只渲染一次。
import { renderBrandCard, brandFingerprint, buildBrandModel, type BrandModel } from './brand'
import { loadCardFonts } from './fonts'

/** 单格缓存：同一个 key 的并发调用共用一次 make()；失败不缓存，下次请求重试。key 变了就重做。 */
export class SingleFlight<T> {
  private slot: { key: string; value: Promise<T> } | null = null

  get(key: string, make: () => Promise<T>): Promise<T> {
    if (this.slot?.key === key) return this.slot.value
    const value = (async () => make())()
    const slot = { key, value }
    this.slot = slot
    value.catch(() => {
      if (this.slot === slot) this.slot = null
    })
    return value
  }
}

export interface BrandDeps {
  cache: SingleFlight<Buffer>
  render?: typeof renderBrandCard
  /** 字体能渲染的字符。默认取分享卡字体 */
  loadRenderable?: () => Promise<ReadonlySet<string>>
}

export function createBrandDeps(partial: Partial<BrandDeps> = {}): BrandDeps {
  return { cache: new SingleFlight<Buffer>(), ...partial }
}

const text = (status: number, message: string) =>
  new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })

/** If-None-Match 可以是 *、单个、逗号分隔的多个，也可能带 W/ 前缀；比较时不分强弱 */
export function etagMatches(header: string | null, etag: string): boolean {
  if (!header) return false
  const bare = (s: string) => s.trim().replace(/^W\//, '')
  return header.split(',').some((t) => bare(t) === '*' || bare(t) === bare(etag))
}

export async function handleBrandOgRequest(request: Request, deps: BrandDeps): Promise<Response> {
  let model: BrandModel
  try {
    const renderable = await (deps.loadRenderable ?? (async () => (await loadCardFonts()).renderable))()
    model = buildBrandModel(renderable)
  } catch (e) {
    console.error(`[card] 品牌图准备失败：${(e as Error).name}`)
    return text(500, '品牌图生成失败，请稍后重试。')
  }

  const fingerprint = brandFingerprint(model)
  const etag = `"${fingerprint}"`
  const headers: Record<string, string> = {
    ETag: etag,
    // 图是固定的：改版式会换 ETag，一天后各处缓存都会来核对
    'Cache-Control': 'public, max-age=86400',
    'Content-Type': 'image/png',
  }
  if (etagMatches(request.headers.get('if-none-match'), etag)) return new Response(null, { status: 304, headers })

  try {
    const render = deps.render ?? renderBrandCard
    const png = await deps.cache.get(fingerprint, async () => {
      const r = await render(model)
      if (r.overflows.length > 0) console.warn(`[card] 品牌图版面溢出 ${r.overflows.map((o) => o.region).join(',')}`)
      return r.png
    })
    return new Response(new Uint8Array(png), { status: 200, headers: { ...headers, 'Content-Length': String(png.length) } })
  } catch (e) {
    console.error(`[card] 品牌图渲染失败：${(e as Error).name}`)
    return text(500, '品牌图生成失败，请稍后重试。')
  }
}
