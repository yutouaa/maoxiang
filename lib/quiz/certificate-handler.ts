// 出认定书请求的核心逻辑：开关、校验、限流、计分、出图。路由只把真实依赖传进来，不起服务就能测。
// 猫名只画进这一张图：不落库、不进日志。分数在服务端按答案重算，客户端给不了假结果。
import { createHash } from 'node:crypto'
import { renderCertificate, type CertificateModel } from '@/lib/card/cert'
import { loadCardFonts } from '@/lib/card/fonts'
import { BUSY_RETRY_AFTER_SECONDS, isSkipped, MAX_RENDER_QUEUE, Semaphore, WindowLimiter } from '@/lib/card/limit'
import { resolveOrigin } from '@/lib/card/origin'
import { NAME_MAX_CHARS, sanitizeName } from '@/lib/card/text'
import { todayInShanghai, type ContentSafety } from '@/lib/contracts'
import { clientAddress } from '@/lib/platform/client-address'
import { readBodyCapped } from '@/lib/platform/http'
import { chineseDate } from './date'
import { isCompleteAnswers, scoreQuiz } from './score'
import type { Quiz } from './types'

export const MAX_CERTIFICATE_BODY_BYTES = 2 * 1024

export interface CertificateDeps {
  loadQuiz(species: string): Quiz | null
  safety: ContentSafety
  limiter: WindowLimiter
  semaphore: Semaphore
  /** 开关打开时才会调用：请求方是否已登录。账号功能没开时应返回 true，否则用户进不去。 */
  requireLogin: boolean
  isSignedIn(headers: Headers): boolean | Promise<boolean>
  now(): Date
  render?: typeof renderCertificate
  env?: Record<string, string | undefined>
}

export function certificateLimits() {
  // 每个来源每分钟最多 20 张；全局同时最多 2 张在渲
  return { limiter: new WindowLimiter(20, 60_000), semaphore: new Semaphore(2) }
}

const error = (status: number, code: string, message: string, headers: Record<string, string> = {}) =>
  Response.json({ error: { code, message } }, { status, headers: { 'Cache-Control': 'no-store', ...headers } })

/** 客户端已走，响应没人读；状态码只为日志好认（nginx 的 499 约定） */
const gone = () => new Response(null, { status: 499, headers: { 'Cache-Control': 'no-store' } })

export async function handleCertificateRequest(request: Request, species: string, deps: CertificateDeps): Promise<Response> {
  const quiz = deps.loadQuiz(species)
  if (!quiz) return error(404, 'not_found', '没有这项测试。')

  if (deps.requireLogin && !(await deps.isSignedIn(request.headers))) return error(401, 'login_required', quiz.copy.loginRequired)

  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return error(400, 'invalid_input', '请求格式不对。')
  const read = await readBodyCapped(request, MAX_CERTIFICATE_BODY_BYTES)
  if (!read.ok) return error(400, 'invalid_input', '请求格式不对。')
  let body: unknown
  try {
    body = JSON.parse(new TextDecoder().decode(read.bytes))
  } catch {
    return error(400, 'invalid_input', '请求格式不对。')
  }
  const { name: rawName, answers } = (body ?? {}) as { name?: unknown; answers?: unknown }
  if (!isCompleteAnswers(quiz, answers)) return error(400, 'invalid_input', '题目没有答完，请重新测一次。')
  if (rawName !== undefined && typeof rawName !== 'string') return error(400, 'invalid_input', '请求格式不对。')
  const trimmed = (rawName ?? '').trim()
  if ([...trimmed].length > NAME_MAX_CHARS) return error(400, 'invalid_input', `名字最长 ${NAME_MAX_CHARS} 个字。`)
  if (trimmed && !(await deps.safety.checkText(trimmed, species)).safe) return error(400, 'invalid_input', '这个名字用不了，换一个试试。')

  // 客户端已经断开就不必出图了（Next 在连接关闭时会让 request.signal 中止）
  if (request.signal.aborted) return gone()
  // 排队有界：先看队再扣限流额度，被拒的请求不占额度
  if (deps.semaphore.waiting >= MAX_RENDER_QUEUE) return error(503, 'busy', '现在要出图的人太多了，请稍后再试。', { 'Retry-After': String(BUSY_RETRY_AFTER_SECONDS) })
  const wait = deps.limiter.take(clientAddress(request.headers) ?? 'local')
  if (wait !== null) return error(429, 'rate_limited', '请求太频繁了，请稍后再试。', { 'Retry-After': String(wait) })

  const result = scoreQuiz(quiz, answers)
  const { renderable } = await loadCardFonts()
  const name = sanitizeName(trimmed, renderable, quiz.copy.fallbackName)
  const today = todayInShanghai(deps.now())
  const date = `${today.year}-${String(today.month).padStart(2, '0')}-${String(today.day).padStart(2, '0')}`
  const serial = createHash('sha256').update(`${species}|${name}|${answers.join('')}|${date}`).digest('hex').slice(0, 8).toUpperCase()
  const origin = resolveOrigin(request.headers, deps.env)
  const [leadBefore = '', leadAfter = ''] = quiz.copy.certificateLead.split('{name}').map((s) => s.trim())
  const model: CertificateModel = {
    species,
    name,
    brand: quiz.copy.certificateBrand,
    heading: quiz.copy.certificateTitle,
    leadBefore,
    leadAfter,
    scan: quiz.copy.scan,
    serialLabel: quiz.copy.serial,
    note: quiz.copy.certificateNote,
    title: result.title,
    code: result.code,
    tag: result.tag,
    comment: result.comment,
    axes: result.axes.map((a) => {
      const win = a.counts[0] > a.counts[1] ? 0 : 1
      return { label: a.axis.label, pole: a.axis.poles[win] }
    }),
    serial,
    dateText: chineseDate(today),
    url: `${origin}/${species}/quiz`,
  }

  const render = deps.render ?? renderCertificate
  let rendered: Awaited<ReturnType<typeof render>>
  try {
    // 排到之后客户端已经走了就不渲（见 Semaphore.run）
    rendered = await deps.semaphore.run(() => render(model), () => !request.signal.aborted)
  } catch (e) {
    if (isSkipped(e)) return gone()
    throw e
  }
  if (rendered.overflows.length > 0) console.warn(`[cert] 版面溢出 ${rendered.overflows.map((o) => o.region).join(',')}（species=${species}）`)
  return new Response(new Uint8Array(rendered.png), {
    status: 200,
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', 'Content-Length': String(rendered.png.length) },
  })
}
