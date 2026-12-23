// 出合盘图、座次图请求的核心逻辑：校验、限流、取记录、推演、出图。路由只把真实依赖传进来，不起服务就能测。
// 请求里只有结果编号和座次题的答案，盘面和名字从已存的记录里取，客户端给不了假结果；照片永远不经过这里。
import { renderHepan, shorten, type HepanModel } from '@/lib/card/hepan'
import { loadCardFonts } from '@/lib/card/fonts'
import { BUSY_RETRY_AFTER_SECONDS, isSkipped, MAX_RENDER_QUEUE, Semaphore, WindowLimiter } from '@/lib/card/limit'
import { resolveOrigin } from '@/lib/card/origin'
import { sanitizeName } from '@/lib/card/text'
import { isContractError, todayInShanghai, type ReadingRecord } from '@/lib/contracts'
import { clientAddress } from '@/lib/platform/client-address'
import { readBodyCapped } from '@/lib/platform/http'
import { chineseDate } from '@/lib/quiz/date'
import { fill } from '@/lib/quiz/fill'
import { pairPets } from './pair'
import { MAX_SEATS, MIN_SEATS, rankSeats } from './seats'
import type { HepanData, HepanPet } from './types'

export const MAX_HEPAN_BODY_BYTES = 2 * 1024
/** 图上「谁让着谁」这一格写得下的名字长度 */
const YIELD_NAME_CHARS = 5

export interface HepanDeps {
  loadHepan(species: string): HepanData | null
  /** 取不到时抛契约里的 not_found */
  getRecord(species: string, id: string): ReadingRecord
  limiter: WindowLimiter
  semaphore: Semaphore
  now(): Date
  render?: typeof renderHepan
  env?: Record<string, string | undefined>
}

export function hepanLimits() {
  // 每个来源每分钟最多 20 张；全局同时最多 2 张在渲
  return { limiter: new WindowLimiter(20, 60_000), semaphore: new Semaphore(2) }
}

interface PetRequest {
  id: string
  socialSide: 0 | 1 | null
  answers: (0 | 1)[]
}

type Mode = 'pair' | 'seats'

const isSide = (v: unknown): v is 0 | 1 => v === 0 || v === 1

function parsePets(data: HepanData, mode: Mode, raw: unknown): PetRequest[] | null {
  const [min, max] = mode === 'pair' ? [2, 2] : [MIN_SEATS, MAX_SEATS]
  if (!Array.isArray(raw) || raw.length < min || raw.length > max) return null
  const pets: PetRequest[] = []
  for (const item of raw) {
    const { id, socialSide, answers } = (item ?? {}) as { id?: unknown; socialSide?: unknown; answers?: unknown }
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || pets.some((p) => p.id === id)) return null
    if (socialSide !== undefined && socialSide !== null && !isSide(socialSide)) return null
    if (mode === 'seats' && !(Array.isArray(answers) && answers.length === data.seats.questions.length && answers.every(isSide))) return null
    pets.push({ id, socialSide: isSide(socialSide) ? socialSide : null, answers: mode === 'seats' ? (answers as (0 | 1)[]) : [] })
  }
  return pets
}

const error = (status: number, code: string, message: string, headers: Record<string, string> = {}) =>
  Response.json({ error: { code, message } }, { status, headers: { 'Cache-Control': 'no-store', ...headers } })

/** 客户端已走，响应没人读；状态码只为日志好认（nginx 的 499 约定） */
const gone = () => new Response(null, { status: 499, headers: { 'Cache-Control': 'no-store' } })

export async function handleHepanRequest(request: Request, species: string, deps: HepanDeps): Promise<Response> {
  const data = deps.loadHepan(species)
  if (!data) return error(404, 'not_found', '没有这项玩法。')
  const bad = () => error(400, 'invalid_input', '请求格式不对。')

  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return bad()
  const read = await readBodyCapped(request, MAX_HEPAN_BODY_BYTES)
  if (!read.ok) return bad()
  let body: unknown
  try {
    body = JSON.parse(new TextDecoder().decode(read.bytes))
  } catch {
    return bad()
  }
  const { mode, pets: rawPets } = (body ?? {}) as { mode?: unknown; pets?: unknown }
  if (mode !== 'pair' && mode !== 'seats') return bad()
  const requested = parsePets(data, mode, rawPets)
  if (!requested) return bad()

  // 客户端已经断开就不必出图了（Next 在连接关闭时会让 request.signal 中止）
  if (request.signal.aborted) return gone()
  // 排队有界：先看队再扣限流额度，被拒的请求不占额度
  if (deps.semaphore.waiting >= MAX_RENDER_QUEUE) return error(503, 'busy', '现在要出图的人太多了，请稍后再试。', { 'Retry-After': String(BUSY_RETRY_AFTER_SECONDS) })
  const wait = deps.limiter.take(clientAddress(request.headers) ?? 'local')
  if (wait !== null) return error(429, 'rate_limited', '请求太频繁了，请稍后再试。', { 'Retry-After': String(wait) })

  const { renderable } = await loadCardFonts()
  let pets: (HepanPet & { answers: (0 | 1)[] })[]
  try {
    pets = requested.map((p) => {
      const record = deps.getRecord(species, p.id)
      return { id: p.id, name: sanitizeName(record.input.name, renderable, data.copy.fallbackName), chart: record.chart, socialSide: p.socialSide, answers: p.answers }
    })
  } catch (e) {
    if (isContractError(e) && e.code === 'not_found') return error(404, 'not_found', data.copy.missing)
    throw e
  }

  const model = buildHepanModel(data, mode, pets, {
    date: chineseDate(todayInShanghai(deps.now())),
    url: `${resolveOrigin(request.headers, deps.env)}/${species}/hepan`,
  })
  const render = deps.render ?? renderHepan
  let rendered: Awaited<ReturnType<typeof render>>
  try {
    // 排到之后客户端已经走了就不渲（见 Semaphore.run）
    rendered = await deps.semaphore.run(() => render(model), () => !request.signal.aborted)
  } catch (e) {
    if (isSkipped(e)) return gone()
    throw e
  }
  if (rendered.overflows.length > 0) console.warn(`[hepan] 版面溢出 ${rendered.overflows.map((o) => o.region).join(',')}（species=${species}）`)
  return new Response(new Uint8Array(rendered.png), {
    status: 200,
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', 'Content-Length': String(rendered.png.length) },
  })
}

export function buildHepanModel(
  data: HepanData,
  mode: Mode,
  pets: readonly (HepanPet & { answers: (0 | 1)[] })[],
  at: { date: string; url: string },
): HepanModel {
  const { copy } = data
  const shared = { brand: copy.brand, dateText: at.date, url: at.url }
  if (mode === 'seats') {
    const [top, ...others] = rankSeats(data, pets)
    return {
      ...shared,
      kind: 'seats',
      heading: copy.seatsTitle,
      scan: copy.seatsScan,
      note: copy.seatsNote,
      stampTop: copy.stampTop,
      top: { name: top.name, title: top.title },
      others: others.map((s) => ({ name: s.name, title: s.title })),
    }
  }
  const [a, b] = pets
  const result = pairPets(data, a, b)
  const yielding = pairPets(data, { ...a, name: shorten(a.name, YIELD_NAME_CHARS) }, { ...b, name: shorten(b.name, YIELD_NAME_CHARS) }).yielding.text
  const none = result.relation === 'none'
  return {
    ...shared,
    kind: 'pair',
    heading: copy.title,
    scan: copy.pairScan,
    note: copy.pairNote,
    names: [a.name, b.name],
    and: copy.and,
    mark: none ? copy.noRelationMark : result.relation,
    markNote: none ? copy.noRelationNote : result.pair,
    title: result.title,
    comment: result.comment,
    cells: [{ label: copy.yieldLabel, value: yielding }, ...(result.social ? [{ label: copy.socialLabel, value: result.social }] : [])],
  }
}

/** 结果页上给读屏和图片替代文字用的一句话。 */
export function seatsSummary(data: HepanData, seats: readonly { name: string; title: string }[]): string {
  return fill(data.copy.seatsAlt, { list: seats.map((s) => `${s.name}${s.title}`).join('，') })
}
