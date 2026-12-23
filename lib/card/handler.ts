// 出图请求的核心逻辑：解析、取数、算指纹、条件请求、缓存、限流、渲染。
// 路由文件（app/api/[species]/card/[id]/route.ts）只是把真实依赖传进来，
// 这里的依赖都可注入，所以不起服务就能测。
import type { ReadingRecord } from '@/lib/contracts'
import { PngCache, cardFingerprint, type CachedPng } from './cache'
import { renderCard, type CardVariant } from './render'
import { loadCardFonts } from './fonts'
import { loadTheme } from './theme'
import { buildCardModel } from './model'
import type { CardModel } from './types'
import { BUSY_RETRY_AFTER_SECONDS, isSkipped, MAX_RENDER_QUEUE, Semaphore, WindowLimiter } from './limit'
import { resolveOrigin, shareUrlFor } from './origin'
import { clientAddress } from '@/lib/platform/client-address'

/** 取数结果：结果记录（契约 ReadingRecord）。里面没有照片，也没有生日。 */
export type CardRecord = ReadingRecord

/** 一次进行中的渲染。wanted 是还在等这张图的请求数（创建者算一个，后来加入的各算一个，请求断开就减一）。 */
export interface Flight {
  promise: Promise<CachedPng>
  wanted: number
}

export interface CardDeps {
  loadRecord(species: string, id: string): Promise<CardRecord | null>
  cache: PngCache
  limiter: WindowLimiter
  semaphore: Semaphore
  /** 正在渲染的图，按指纹登记：同一张图的并发请求共用一次渲染，不各自再渲一遍。 */
  inflight: Map<string, Flight>
  render?: typeof renderCard
  env?: Record<string, string | undefined>
}

// 结果编号的格式与契约 resultIdSchema 一致（16 到 40 位）
const FILE_RE = /^([A-Za-z0-9_-]{16,40})(\.og)?\.png$/

const text = (status: number, message: string, headers: Record<string, string> = {}) =>
  new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers } })

function clientKey(request: Request): string {
  // 与接口层同一取法（从右往左数可信代理跳数），最左一项是客户端自己写的，不能当作限流依据
  return clientAddress(request.headers) ?? 'local'
}

export function createDeps(partial: Pick<CardDeps, 'loadRecord'> & Partial<CardDeps>): CardDeps {
  return {
    cache: new PngCache(64),
    // 每个 IP 每分钟最多 30 次真渲染；全局最多同时 2 个渲染
    limiter: new WindowLimiter(30, 60_000),
    semaphore: new Semaphore(2),
    inflight: new Map(),
    ...partial,
  }
}

/** 客户端已走，响应没人读；状态码只为日志好认（nginx 的 499 约定） */
const gone = () => new Response(null, { status: 499, headers: { 'Cache-Control': 'no-store' } })

/** 加入一次渲染：数一个「还在等」的请求，请求断开就减一；返回的函数在离开时摘掉监听，不泄漏。 */
function attach(flight: Flight, signal: AbortSignal): () => void {
  flight.wanted++
  let counted = true
  const onAbort = () => {
    if (counted) {
      counted = false
      flight.wanted--
    }
  }
  signal.addEventListener('abort', onAbort, { once: true })
  return () => signal.removeEventListener('abort', onAbort)
}

interface RenderJob {
  fingerprint: string
  etag: string
  model: CardModel
  variant: CardVariant
  species: string
  render: typeof renderCard
}

/**
 * 缓存没命中：加入已有的渲染，或者自己排队渲一个。返回图，或者直接可发出的响应（限流、排队满、客户端已走、失败）。
 *
 * 排队有界：等名额的任务已有 MAX_RENDER_QUEUE 个就回 503，不再排。
 * 感知断开：每个渲染记着还有几个请求在等它；轮到它时一个都不剩就不渲（见 Semaphore.run）。
 * 竞态：创建者断开后、登记还没撤掉之前加入的请求，会拿到「被跳过」的结果；它自己还在，就重新走一遍（这回由它来创建）。
 */
async function renderOrJoin(request: Request, deps: CardDeps, job: RenderJob): Promise<CachedPng | Response> {
  const { fingerprint, etag, model, variant, species, render } = job
  for (let attempt = 0; attempt < 3; attempt++) {
    // 同一张图已经有人在渲了：等它的结果，不占限流额度、不再排一次渲染
    let flight = deps.inflight.get(fingerprint)
    if (!flight) {
      // 先看排队再扣限流额度：被拒的请求不占额度
      if (deps.semaphore.waiting >= MAX_RENDER_QUEUE) return text(503, '现在要出图的人太多了，请稍后再试。', { 'Retry-After': String(BUSY_RETRY_AFTER_SECONDS) })
      const wait = deps.limiter.take(clientKey(request))
      if (wait !== null) return text(429, '请求太频繁了，请稍后再试。', { 'Retry-After': String(wait) })
      const created: Flight = { promise: undefined as never, wanted: 0 }
      created.promise = deps.semaphore
        .run(
          () => render(model, variant),
          () => created.wanted > 0,
        )
        .then((result) => {
          const done: CachedPng = { png: result.png, etag }
          deps.cache.set(fingerprint, done)
          if (result.overflows.length > 0) console.warn(`[card] 版面溢出 ${result.overflows.map((o) => o.region).join(',')}（species=${species}）`)
          return done
        })
        .finally(() => {
          if (deps.inflight.get(fingerprint) === created) deps.inflight.delete(fingerprint)
        })
      created.promise.catch(() => {}) // 没人在等时（全断开了）也不能留下未处理的拒绝
      deps.inflight.set(fingerprint, created)
      flight = created
    }
    const detach = attach(flight, request.signal)
    try {
      return await flight.promise
    } catch (e) {
      if (isSkipped(e)) {
        if (request.signal.aborted) return gone()
        continue // 加入的那次渲染因为创建者都走了而被跳过，自己还在等：重来
      }
      // 只记错误类型，不记名字、引文等内容
      console.error(`[card] 渲染失败：${(e as Error).name}`)
      return text(500, '卡片生成失败，请稍后重试。')
    } finally {
      detach()
    }
  }
  return text(503, '现在要出图的人太多了，请稍后再试。', { 'Retry-After': String(BUSY_RETRY_AFTER_SECONDS) })
}

export async function handleCardRequest(request: Request, params: { species: string; id: string }, deps: CardDeps): Promise<Response> {
  const m = FILE_RE.exec(params.id)
  if (!m) return text(404, '找不到这张卡片。')
  const id = m[1]
  const variant: CardVariant = m[2] ? 'og' : 'card'
  const render = deps.render ?? renderCard

  let theme
  try {
    theme = (await loadTheme(params.species)).theme
  } catch {
    return text(404, '找不到这张卡片。')
  }

  const record = await deps.loadRecord(params.species, id)
  if (!record) return text(404, '找不到这张卡片，链接可能已过期，或结果已被删除。')

  const { renderable } = await loadCardFonts()
  const model = buildCardModel({ record, shareUrl: shareUrlFor(resolveOrigin(request.headers, deps.env), params.species, id), theme, renderable })
  const contractVersion = `${record.chart.schemaVersion}.${record.reading?.schemaVersion ?? 0}`
  const fingerprint = cardFingerprint(model, variant, contractVersion)
  const etag = `"${fingerprint}"`
  // 没配 SITE_URL 时二维码的域名取自请求头，这样的图不能进共享缓存，否则别人伪造的域名会发给下一个访客
  const pinned = Boolean((deps.env ?? process.env).SITE_URL?.trim())
  const headers: Record<string, string> = {
    ETag: etag,
    // 同一份数据的图不会变；数据变了指纹就变，ETag 随之变。设一小时是为了删除结果后缓存尽快失效。
    'Cache-Control': `${pinned ? 'public' : 'private'}, max-age=3600`,
    'Content-Type': 'image/png',
    'Content-Disposition': `inline; filename="maoxiang-${id}${variant === 'og' ? '-og' : ''}.png"`,
  }

  if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers })

  let hit = deps.cache.get(fingerprint)
  const cacheState = hit ? 'HIT' : 'MISS'
  if (!hit) {
    // 客户端已经断开就不必渲了（Next 在连接关闭时会让 request.signal 中止）
    if (request.signal.aborted) return gone()
    const got = await renderOrJoin(request, deps, { fingerprint, etag, model, variant, species: params.species, render })
    if (got instanceof Response) return got
    hit = got
  }
  return new Response(new Uint8Array(hit.png), { status: 200, headers: { ...headers, 'Content-Length': String(hit.png.length), 'X-Card-Cache': cacheState } })
}
