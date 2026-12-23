// 出图排队：有界、感知客户端断开（lib/card/limit.ts 的 Semaphore 与 lib/card/handler.ts）。
// 用假渲染器加「闸门」控制谁先谁后，不真出图，所以很快。
import { getEventListeners } from 'node:events'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { catFixtures } from '@/fixtures'
import { ensureFonts } from '../../scripts/fonts/ensure.mjs'
import { cardFingerprint } from '../../lib/card/cache'
import { createDeps, handleCardRequest, type CardDeps } from '../../lib/card/handler'
import { BUSY_RETRY_AFTER_SECONDS, isSkipped, MAX_RENDER_QUEUE, Semaphore, SkippedError, WindowLimiter } from '../../lib/card/limit'
import { buildCardModel } from '../../lib/card/model'
import { shareUrlFor } from '../../lib/card/origin'
import type { renderCard } from '../../lib/card/render'
import { loadCardFonts } from '../../lib/card/fonts'
import { loadTheme } from '../../lib/card/theme'

beforeAll(async () => {
  await ensureFonts({ log: () => {} })
}, 240_000)

const exact = catFixtures.exact.record
const idOf = (n: number) => `Q${String(n).padStart(15, '0')}`

function gate() {
  let open!: () => void
  const promise = new Promise<void>((resolve) => (open = resolve))
  return { promise, open }
}

/** 假渲染器：记下每次被调用的卡片编号，等闸门打开才返回 */
function fakeRender(g: ReturnType<typeof gate>, calls: string[]): typeof renderCard {
  return async (model, variant = 'card') => {
    calls.push(model.id)
    await g.promise
    return { png: Buffer.from(`png:${model.id}`), width: 1, height: 1, variant, overflows: [], quoteUsed: 'none', timings: { layoutMs: 0, satoriMs: 0, resvgMs: 0 } }
  }
}

function setup(over: Partial<CardDeps> = {}) {
  const g = gate()
  const calls: string[] = []
  const deps = createDeps({
    loadRecord: async (_s, id) => ({ ...exact, id }),
    env: {},
    render: fakeRender(g, calls),
    semaphore: new Semaphore(1),
    limiter: new WindowLimiter(1000, 60_000),
    ...over,
  })
  const call = (n: number, ctl = new AbortController()) => {
    const request = new Request(`http://localhost:3000/api/cat/card/${idOf(n)}.png`, { signal: ctl.signal })
    return { ctl, request, response: handleCardRequest(request, { species: 'cat', id: `${idOf(n)}.png` }, deps) }
  }
  return { g, calls, deps, call }
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 20))

describe('Semaphore', () => {
  it('run(fn) 照旧：最多同时 N 个，返回 fn 的结果，出错也交还名额', async () => {
    const s = new Semaphore(2)
    let active = 0
    let peak = 0
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        s.run(async () => {
          active++
          peak = Math.max(peak, active)
          await new Promise((r) => setTimeout(r, 5))
          active--
          return i
        }),
      ),
    )
    expect(results).toEqual([0, 1, 2, 3, 4, 5])
    expect(peak).toBe(2)
    await expect(s.run(async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom')
    expect(await s.run(async () => 'ok')).toBe('ok')
    expect(s.waiting).toBe(0)
  })

  it('名额直接交给排队的下一个：新来的不会插队，同时跑的数目也不会超过上限', async () => {
    const s = new Semaphore(1)
    const order: string[] = []
    const g = gate()
    const first = s.run(async () => {
      order.push('first')
      await g.promise
    })
    const second = s.run(async () => void order.push('second'))
    expect(s.waiting).toBe(1)
    g.open()
    // 第一个一结束，同一轮微任务里又来一个新请求：它必须排在 second 后面
    void first.then(() => s.run(async () => void order.push('late')))
    await Promise.all([first, second])
    await settle()
    expect(order).toEqual(['first', 'second', 'late'])
  })

  it('排过队的任务拿到名额后问 stillWanted，没人要就抛 SkippedError、不执行，并把名额交给再下一个', async () => {
    const s = new Semaphore(1)
    const g = gate()
    const ran: string[] = []
    const blocker = s.run(async () => {
      await g.promise
    })
    const skipped = s.run(async () => void ran.push('skipped'), () => false)
    const wanted = s.run(async () => void ran.push('wanted'), () => true)
    g.open()
    await blocker
    await expect(skipped).rejects.toBeInstanceOf(SkippedError)
    await wanted
    expect(ran).toEqual(['wanted'])
    expect(s.waiting).toBe(0)
    expect(await s.run(async () => 'free')).toBe('free') // 名额没丢
  })

  it('没排过队的任务不问 stillWanted（刚到的请求，入口已经查过）', async () => {
    const s = new Semaphore(1)
    const stillWanted = vi.fn(() => false)
    expect(await s.run(async () => 'ran', stillWanted)).toBe('ran')
    expect(stillWanted).not.toHaveBeenCalled()
  })

  it('问 stillWanted 之前先让出一轮事件循环：排在它前面的「断开」回调能先被处理', async () => {
    const s = new Semaphore(1)
    const g = gate()
    let connected = true
    const blocker = s.run(async () => {
      await g.promise
    })
    const queued = s.run(async () => 'rendered', () => connected)
    // 这个回调先于排队任务自己的 setImmediate 登记，代表「已经到了、还没处理」的连接关闭事件
    setImmediate(() => (connected = false))
    g.open()
    await blocker
    await expect(queued).rejects.toSatisfy(isSkipped)
  })
})

describe('出图排队有界', () => {
  it(`等名额的任务已有 ${MAX_RENDER_QUEUE} 个时直接回 503 + Retry-After，不再排，也不占限流额度`, async () => {
    const limiter = new WindowLimiter(1000, 60_000)
    const take = vi.spyOn(limiter, 'take')
    const { g, calls, deps, call } = setup({ limiter })
    // 1 个在渲 + MAX_RENDER_QUEUE 个在排
    const accepted = Array.from({ length: MAX_RENDER_QUEUE + 1 }, (_, i) => call(i).response)
    await vi.waitFor(() => expect(deps.semaphore.waiting).toBe(MAX_RENDER_QUEUE))
    expect(take).toHaveBeenCalledTimes(MAX_RENDER_QUEUE + 1)

    const refused = await call(MAX_RENDER_QUEUE + 1).response
    expect(refused.status).toBe(503)
    expect(refused.headers.get('retry-after')).toBe(String(BUSY_RETRY_AFTER_SECONDS))
    expect(await refused.text()).toContain('请稍后再试')
    expect(take).toHaveBeenCalledTimes(MAX_RENDER_QUEUE + 1) // 被拒的没有扣额度
    expect(deps.semaphore.waiting).toBe(MAX_RENDER_QUEUE)

    // 同一张已经在排的图再来一个请求：是加入，不是新排，不受上限影响
    const joiner = call(3).response
    g.open()
    const done = await Promise.all([...accepted, joiner])
    expect(done.map((r) => r.status)).toEqual(Array(MAX_RENDER_QUEUE + 2).fill(200))
    expect(calls).toHaveLength(MAX_RENDER_QUEUE + 1)
  })
})

describe('出图感知客户端断开', () => {
  it('排队时客户端断开，轮到它也不渲', async () => {
    const { g, calls, deps, call } = setup()
    const a = call(1)
    await vi.waitFor(() => expect(calls).toEqual([idOf(1)]))
    const b = call(2)
    await vi.waitFor(() => expect(deps.semaphore.waiting).toBe(1))
    b.ctl.abort()
    g.open()
    expect((await a.response).status).toBe(200)
    expect((await b.response).status).toBe(499)
    expect(calls).toEqual([idOf(1)])
    expect(deps.inflight.size).toBe(0)
    // 没缓存，也没留下坏状态：同一张图再请求会正常渲
    const again = call(2)
    expect((await again.response).status).toBe(200)
    expect(calls).toEqual([idOf(1), idOf(2)])
  })

  it('请求一到就已经断开：不渲、不扣额度', async () => {
    const limiter = new WindowLimiter(1000, 60_000)
    const take = vi.spyOn(limiter, 'take')
    const { calls, call } = setup({ limiter })
    const ctl = new AbortController()
    ctl.abort()
    expect((await call(1, ctl).response).status).toBe(499)
    expect(calls).toEqual([])
    expect(take).not.toHaveBeenCalled()
  })

  it('同一张图有几个人在等：创建者断开，渲染照做，剩下的人拿到图', async () => {
    const { g, calls, deps, call } = setup()
    const blocker = call(1)
    await vi.waitFor(() => expect(calls).toEqual([idOf(1)]))
    const creator = call(2)
    await vi.waitFor(() => expect(deps.semaphore.waiting).toBe(1))
    const joiner = call(2)
    await vi.waitFor(() => expect(deps.inflight.get(Array.from(deps.inflight.keys())[1])?.wanted).toBe(2))
    creator.ctl.abort()
    g.open()
    expect((await blocker.response).status).toBe(200)
    expect((await joiner.response).status).toBe(200)
    await creator.response
    expect(calls).toEqual([idOf(1), idOf(2)]) // 第二张只渲了一次
    expect(deps.inflight.size).toBe(0)
  })

  it('同一张图的人都走了：不渲', async () => {
    const { g, calls, deps, call } = setup()
    const blocker = call(1)
    await vi.waitFor(() => expect(calls).toEqual([idOf(1)]))
    const first = call(2)
    await vi.waitFor(() => expect(deps.semaphore.waiting).toBe(1))
    const second = call(2)
    await settle()
    first.ctl.abort()
    second.ctl.abort()
    g.open()
    expect((await blocker.response).status).toBe(200)
    expect((await first.response).status).toBe(499)
    expect((await second.response).status).toBe(499)
    expect(calls).toEqual([idOf(1)])
    expect(deps.inflight.size).toBe(0)
  })

  it('竞态：加入的那次渲染刚好因为创建者都走了而被跳过，加入者还在，就重新来过并拿到图', async () => {
    const { calls, deps, call } = setup()
    const render = vi.fn(fakeRender(Object.assign(gate(), { promise: Promise.resolve() }), calls))
    deps.render = render
    // 算出这张图的指纹，在登记表里放一个「创建者都走了、登记还没撤掉」的渲染：它被跳过的结果要等加入者来了才出
    const { theme } = await loadTheme('cat')
    const { renderable } = await loadCardFonts()
    const model = buildCardModel({ record: { ...exact, id: idOf(7) }, shareUrl: shareUrlFor('http://localhost:3000', 'cat', idOf(7)), theme, renderable })
    const fingerprint = cardFingerprint(model, 'card', `${exact.chart.schemaVersion}.${exact.reading?.schemaVersion ?? 0}`)
    let skip!: () => void
    const dead = new Promise<never>((_, reject) => (skip = () => reject(new SkippedError()))).finally(() => deps.inflight.delete(fingerprint))
    dead.catch(() => {})
    const flight = { promise: dead, wanted: 0 }
    deps.inflight.set(fingerprint, flight)

    const joiner = call(7)
    await vi.waitFor(() => expect(flight.wanted).toBe(1)) // 它加入了这次已经没救的渲染
    skip()
    const res = await joiner.response
    expect(res.status).toBe(200)
    expect(render).toHaveBeenCalledTimes(1) // 加入者自己重新创建了一次
    expect(deps.inflight.size).toBe(0)
  })

  it('断开监听用完即摘：正常结束、被跳过、请求失败之后都不留监听', async () => {
    const { g, calls, deps, call } = setup()
    const ok = call(1)
    const waiting = call(2)
    const skipped = call(3)
    await vi.waitFor(() => expect(deps.semaphore.waiting).toBe(2))
    skipped.ctl.abort()
    g.open()
    await Promise.all([ok.response, waiting.response, skipped.response])
    for (const c of [ok, waiting, skipped]) expect(getEventListeners(c.request.signal, 'abort'), '遗留的 abort 监听').toHaveLength(0)

    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const bad = setup({ render: async () => Promise.reject(new Error('boom')) })
    const failing = bad.call(1)
    expect((await failing.response).status).toBe(500)
    expect(getEventListeners(failing.request.signal, 'abort')).toHaveLength(0)
    spy.mockRestore()
    expect(calls).toEqual([idOf(1), idOf(2)])
  })

  it('被跳过不算失败：不打错误日志，下一个排队的照常渲', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { g, calls, deps, call } = setup()
    const a = call(1)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    const gone = call(2)
    const stays = call(3)
    await vi.waitFor(() => expect(deps.semaphore.waiting).toBe(2))
    gone.ctl.abort()
    g.open()
    expect((await a.response).status).toBe(200)
    expect((await gone.response).status).toBe(499)
    expect((await stays.response).status).toBe(200)
    expect(calls).toEqual([idOf(1), idOf(3)])
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})
