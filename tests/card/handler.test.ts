import crypto from 'node:crypto'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { catFixtures, allCatFixtures } from '@/fixtures'
import { readingRecordSchema, type ReadingRecord } from '@/lib/contracts'
import { ensureFonts } from '../../scripts/fonts/ensure.mjs'
import { createDeps, handleCardRequest } from '../../lib/card/handler'
import { buildCardModel, pickQuote } from '../../lib/card/model'
import { buildShareMetadata, cardImageUrl } from '../../lib/card/meta'
import { resolveOrigin, shareUrlFor } from '../../lib/card/origin'
import { PngCache, cardFingerprint } from '../../lib/card/cache'
import { CARD_TEMPLATE_VERSION } from '../../lib/card/types'
import { Semaphore, WindowLimiter } from '../../lib/card/limit'
import { loadTheme } from '../../lib/card/theme'
import { loadCardFonts } from '../../lib/card/fonts'
import { renderCard } from '../../lib/card/render'
import { LONGEST_QUOTE, MAX_BYTES } from './samples'

beforeAll(async () => {
  await ensureFonts({ log: () => {} })
}, 240_000)

const exact = catFixtures.exact.record
const ID = exact.id
const withId = (id: string, over: Partial<ReadingRecord> = {}): ReadingRecord => ({ ...exact, id, ...over })
const req = (id = `${ID}.png`, init: RequestInit = {}) => new Request(`http://localhost:3000/api/cat/card/${id}`, init)
const call = (d: ReturnType<typeof deps>, id = `${ID}.png`, init: RequestInit = {}, species = 'cat') => handleCardRequest(req(id, init), { species, id }, d)
function deps(over: Partial<Parameters<typeof createDeps>[0]> = {}) {
  return createDeps({ loadRecord: async (_s, id) => withId(id.length ? ID : ID), env: {}, ...over })
}
const bytesOf = async (r: Response) => Buffer.from(await r.arrayBuffer())

describe('契约夹具能直接喂给卡片', () => {
  it('夹具里的 record 都通过 ReadingRecord 契约', () => {
    for (const f of allCatFixtures) expect(() => readingRecordSchema.parse(f.record)).not.toThrow()
  })

  for (const f of allCatFixtures) {
    for (const variant of ['card', 'og'] as const) {
      it(`${f.dir} · ${variant}：正常版与降级版都出得了图，无溢出，体积在上限内`, async () => {
        const { theme } = await loadTheme('cat')
        const { renderable } = await loadCardFonts()
        for (const reading of [f.reading, f.readingDegraded, null]) {
          const model = buildCardModel({ record: { ...f.record, reading }, shareUrl: shareUrlFor('http://localhost:3000', 'cat', f.id), theme, renderable })
          const r = await renderCard(model, variant)
          expect(r.overflows, JSON.stringify(r.overflows)).toEqual([])
          expect(r.png.length).toBeLessThanOrEqual(MAX_BYTES[variant])
        }
      })
    }
  }
})

describe('从结果记录映射成卡片数据', () => {
  it('引文优先取「相」一节里的古籍块，出处带来源层级', () => {
    expect(pickQuote(exact.reading)).toEqual({ text: '纯白而尾独黑者，名雪里拖枪，最吉', cite: '《猫苑》· 相猫经原文' })
  })
  it('没有可用古籍引文时返回 null', () => {
    expect(pickQuote({ sections: exact.reading!.sections, citations: [] })).toBeNull()
    expect(pickQuote(null)).toBeNull()
    expect(pickQuote({ sections: [], citations: [{ id: 'x', quote: LONGEST_QUOTE + LONGEST_QUOTE, book: 'b', layer: 'l' }] })).toBeNull()
  })
  it('名字过滤、命格名取日柱纳音、毛色取剪影分组、二维码指向 resultPath', async () => {
    const { theme } = await loadTheme('cat')
    const { renderable } = await loadCardFonts()
    const rec = withId(ID, { input: { ...exact.input, name: '橘子🐱' } })
    const m = buildCardModel({ record: rec, shareUrl: shareUrlFor('http://h', 'cat', ID), theme, renderable })
    expect(m.name).toBe('橘子')
    expect(m.fateTitle).toBe(`${exact.chart.pillars.day.nayin}命`)
    expect(m.coatGroup).toBe('white')
    expect(m.shareUrl).toBe(`http://h/cat/r/${ID}`)
    expect(m.pillars.map((p) => p.ganzhi)).toEqual([exact.chart.pillars.year.ganzhi, exact.chart.pillars.month.ganzhi, exact.chart.pillars.day.ganzhi])
  })
  it('三组夹具的毛色分别落到白、黑两组', async () => {
    const { theme } = await loadTheme('cat')
    const { renderable } = await loadCardFonts()
    const group = (r: ReadingRecord) => buildCardModel({ record: r, shareUrl: 'http://h/x', theme, renderable }).coatGroup
    expect(group(catFixtures.yearMonth.record)).toBe('black')
    expect(group(catFixtures.adoption.record)).toBe('black')
  })
})

describe('出图路由逻辑', () => {
  it('200：image/png，带 ETag 与缓存头，主卡 1080×1440', async () => {
    const res = await call(deps())
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('etag')).toMatch(/^"[0-9a-f]{32}"$/)
    expect(res.headers.get('cache-control')).toContain('max-age')
    const buf = await bytesOf(res)
    expect(buf.readUInt32BE(16)).toBe(1080)
    expect(buf.readUInt32BE(20)).toBe(1440)
    expect(buf.length).toBeLessThanOrEqual(MAX_BYTES.card)
  })

  it('没配 SITE_URL 时域名来自请求头，图只许浏览器自己缓存；配了才进共享缓存', async () => {
    expect((await call(deps())).headers.get('cache-control')).toBe('private, max-age=3600')
    expect((await call(deps({ env: { SITE_URL: 'https://site.example' } }))).headers.get('cache-control')).toBe('public, max-age=3600')
  })

  it('OG 图后缀 .og.png 出 1200×630', async () => {
    const buf = await bytesOf(await call(deps(), `${ID}.og.png`))
    expect([buf.readUInt32BE(16), buf.readUInt32BE(20)]).toEqual([1200, 630])
  })

  it('同一结果二次请求命中缓存，不再渲染', async () => {
    const render = vi.fn(renderCard)
    const d = deps({ render })
    const a = await call(d)
    const b = await call(d)
    expect(a.headers.get('x-card-cache')).toBe('MISS')
    expect(b.headers.get('x-card-cache')).toBe('HIT')
    expect(render).toHaveBeenCalledTimes(1)
    expect((await bytesOf(a)).equals(await bytesOf(b))).toBe(true)
  })

  it('If-None-Match 命中返回 304，不渲染', async () => {
    const d = deps()
    const etag = (await call(d)).headers.get('etag')!
    const render = vi.fn(renderCard)
    const second = await call({ ...d, render }, `${ID}.png`, { headers: { 'if-none-match': etag } })
    expect(second.status).toBe(304)
    expect(render).not.toHaveBeenCalled()
  })

  it('数据变了（解读生成完）指纹就变：缓存键含内容，不会拿到旧图', async () => {
    let current: ReadingRecord = withId(ID, { reading: null, status: 'draft' })
    const d = deps({ loadRecord: async () => current })
    const a = await call(d)
    current = withId(ID)
    const b = await call(d)
    expect(a.headers.get('etag')).not.toBe(b.headers.get('etag'))
  })

  it('缓存键由模板版本、契约版本、版式变体和卡片数据共同决定', async () => {
    const { theme } = await loadTheme('cat')
    const { renderable } = await loadCardFonts()
    const model = buildCardModel({ record: exact, shareUrl: shareUrlFor('http://localhost:3000', 'cat', ID), theme, renderable })
    const sha = (parts: unknown[]) => crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32)
    const base = cardFingerprint(model, 'card', '1.1')
    expect(base).toBe(sha([CARD_TEMPLATE_VERSION, '1.1', 'card', model]))
    // 契约版本、变体、模板版本、数据任何一项变了，键都变
    expect(cardFingerprint(model, 'card', '1.2')).not.toBe(base)
    expect(cardFingerprint(model, 'og', '1.1')).not.toBe(base)
    expect(sha([`${CARD_TEMPLATE_VERSION}+`, '1.1', 'card', model])).not.toBe(base)
    expect(cardFingerprint({ ...model, name: `${model.name}丙` }, 'card', '1.1')).not.toBe(base)
  })

  it('不存在的结果、非法编号、未知物种都是 404（中文提示），不是 500', async () => {
    const none = await call(deps({ loadRecord: async () => null }))
    expect(none.status).toBe(404)
    expect(await none.text()).toContain('找不到')
    expect((await call(deps(), 'x.png')).status).toBe(404)
    expect((await call(deps(), ID)).status).toBe(404)
    expect((await call(deps(), `${ID}.png`, {}, '../etc')).status).toBe(404)
    expect((await call(deps(), `${ID}.png`, {}, 'nosuch')).status).toBe(404)
  })

  it('限流：缓存未命中的渲染按 IP 计数，超额返回 429 与 Retry-After；命中缓存不占额度', async () => {
    const d = deps({ limiter: new WindowLimiter(2, 60_000) })
    const ids = ['AAAAAAAAAAAAAA01', 'AAAAAAAAAAAAAA02', 'AAAAAAAAAAAAAA03']
    const hdr = (ip: string) => ({ headers: { 'x-forwarded-for': ip } })
    const statuses: number[] = []
    for (const id of ids) {
      const r = await call(d, `${id}.png`, hdr('1.2.3.4'))
      statuses.push(r.status)
      if (r.status === 429) expect(Number(r.headers.get('retry-after'))).toBeGreaterThan(0)
    }
    expect(statuses).toEqual([200, 200, 429])
    expect((await call(d, `${ids[0]}.png`, hdr('1.2.3.4'))).status).toBe(200) // 命中缓存
    expect((await call(d, `${ids[2]}.png`, hdr('5.6.7.8'))).status).toBe(200) // 别的 IP
  })

  it('同一张图的并发冷请求共用一次渲染，也不多占限流额度；失败不缓存，下一次重新渲', async () => {
    let calls = 0
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const real = renderCard
    const slow: typeof renderCard = async (model, variant) => {
      calls++
      await gate
      return real(model, variant)
    }
    const d = deps({ render: slow, limiter: new WindowLimiter(1, 60_000) })
    const hdr = { headers: { 'x-forwarded-for': '1.2.3.4' } }
    // 限流额度只有 1 次：若每个请求各渲一遍，后两个会被 429
    const pending = [call(d, `${ID}.png`, hdr), call(d, `${ID}.png`, hdr), call(d, `${ID}.png`, hdr)]
    await vi.waitFor(() => expect(calls).toBe(1))
    expect(d.inflight.size).toBe(1)
    release()
    const rs = await Promise.all(pending)
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200])
    expect(calls).toBe(1)
    expect(d.inflight.size).toBe(0)
    const bodies = await Promise.all(rs.map(bytesOf))
    expect(bodies[1].equals(bodies[0]) && bodies[2].equals(bodies[0])).toBe(true)
    expect((await call(d, `${ID}.png`, hdr)).headers.get('x-card-cache')).toBe('HIT')

    // 失败：同时等着的请求都拿到 500，登记被清掉，没有缓存坏结果；之后重试会重新渲
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    let boom = true
    const flaky: typeof renderCard = async (model, variant) => {
      calls++
      if (boom) throw new Error('boom')
      return real(model, variant)
    }
    const f = deps({ render: flaky })
    const before = calls
    const failed = await Promise.all([call(f, `${ID}.png`), call(f, `${ID}.png`)])
    expect(failed.map((r) => r.status)).toEqual([500, 500])
    expect(calls - before).toBe(1)
    expect(f.inflight.size).toBe(0)
    spy.mockRestore()
    boom = false
    expect((await call(f, `${ID}.png`)).status).toBe(200)
  })

  it('渲染抛错返回 500 中文提示，且日志里不出现宠物名', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await call(deps({ render: async () => { throw new Error(`boom ${exact.input.name}`) } }))
    expect(res.status).toBe(500)
    expect(await res.text()).toContain('卡片生成失败')
    expect(spy.mock.calls.flat().join(' ')).not.toContain(exact.input.name)
    spy.mockRestore()
  })

  it('狗桩物种同样能出图（不改代码，只有 card.json 与剪影资源）', async () => {
    const res = await call(deps({ loadRecord: async () => withId(ID, { species: 'fixture-dog' }) }), `${ID}.png`, {}, 'fixture-dog')
    expect(res.status).toBe(200)
  })
})

describe('缓存、限流、并发上限', () => {
  it('LRU 超过容量淘汰最久没用的', () => {
    const c = new PngCache(2)
    c.set('a', { png: Buffer.from('a'), etag: 'a' })
    c.set('b', { png: Buffer.from('b'), etag: 'b' })
    c.get('a')
    c.set('c', { png: Buffer.from('c'), etag: 'c' })
    expect(c.get('b')).toBeUndefined()
    expect(c.get('a')).toBeDefined()
    expect(c.size).toBe(2)
  })
  it('滑动窗口过期后恢复额度', () => {
    let t = 0
    const l = new WindowLimiter(1, 1000, () => t)
    expect(l.take('k')).toBeNull()
    expect(l.take('k')).toBe(1)
    t = 1001
    expect(l.take('k')).toBeNull()
  })
  it('信号量最多同时跑 N 个', async () => {
    const s = new Semaphore(2)
    let active = 0
    let peak = 0
    await Promise.all(
      Array.from({ length: 6 }, () =>
        s.run(async () => {
          active++
          peak = Math.max(peak, active)
          await new Promise((r) => setTimeout(r, 10))
          active--
        }),
      ),
    )
    expect(peak).toBe(2)
  })
})

describe('分享页 meta 与站点地址', () => {
  it('OG 图地址是绝对地址，页面不被搜索引擎收录', () => {
    const m = buildShareMetadata({ origin: 'http://localhost:3000', species: 'cat', id: ID, title: '雪团的命格', description: '古籍相猫', siteName: '毛相' })
    expect(m.robots).toEqual({ index: false, follow: false })
    const images = (m.openGraph as { images: { url: string; width: number; height: number }[] }).images
    expect(images[0]).toMatchObject({ url: `http://localhost:3000/api/cat/card/${ID}.og.png`, width: 1200, height: 630 })
    expect(cardImageUrl('http://h', 'cat', ID, 'card')).toBe(`http://h/api/cat/card/${ID}.png`)
  })
  it('SITE_URL 优先；Host 头不合法时回退本地；分享地址只含编号', () => {
    const h = (v: Record<string, string>) => ({ get: (k: string) => v[k.toLowerCase()] ?? null })
    expect(resolveOrigin(h({ host: 'a.example:8080' }), {})).toBe('http://a.example:8080')
    expect(resolveOrigin(h({ host: 'evil.com/x?y=<script>' }), {})).toBe('http://localhost:3000')
    expect(resolveOrigin(h({ host: 'a.example' }), { SITE_URL: 'https://site.example/ignored' })).toBe('https://site.example')
    expect(() => resolveOrigin(h({}), { SITE_URL: 'ftp://x' })).toThrow()
    expect(shareUrlFor('http://h', 'cat', ID)).toBe(`http://h/cat/r/${ID}`)
  })
})
