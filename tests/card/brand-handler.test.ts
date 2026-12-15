import { beforeAll, describe, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/brand/og.png/route'
import { ensureFonts } from '../../scripts/fonts/ensure.mjs'
import { brandFingerprint, buildBrandModel, renderBrandCard } from '../../lib/card/brand'
import { SingleFlight, createBrandDeps, etagMatches, handleBrandOgRequest } from '../../lib/card/brand-handler'
import { loadCardFonts } from '../../lib/card/fonts'

beforeAll(async () => {
  await ensureFonts({ log: () => {} })
}, 240_000)

const URL_ = 'http://localhost:3000/api/brand/og.png'
const req = (init: RequestInit = {}) => new Request(URL_, init)
const bytesOf = async (r: Response) => Buffer.from(await r.arrayBuffer())
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** 一张假 PNG（魔数加几个字节）：这一组测试看的是缓存与 HTTP 行为，不必每次真渲染 */
const fakePng = (tag = 'a') => Buffer.concat([PNG_MAGIC, Buffer.from(tag)])
const fakeRender = (png = fakePng()) => vi.fn(async () => ({ png, width: 1200, height: 630, overflows: [] }))

/** 渲染被拦住：测试里手动放行，用来制造「多个请求同时撞上冷启动」 */
function gatedRender() {
  let open!: () => void
  const gate = new Promise<void>((r) => (open = r))
  const render = vi.fn(async () => {
    await gate
    return { png: fakePng('gated'), width: 1200, height: 630, overflows: [] }
  })
  return { render, open }
}

describe('品牌图路由逻辑：缓存与冷启动合并', () => {
  it('同时来 8 个冷请求，只渲染一次，大家拿到同一张图', async () => {
    const { render, open } = gatedRender()
    const deps = createBrandDeps({ render })
    const pending = Array.from({ length: 8 }, () => handleBrandOgRequest(req(), deps))
    // 等所有请求都走到渲染这一步再放行
    await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(1))
    open()
    const res = await Promise.all(pending)
    expect(render).toHaveBeenCalledTimes(1)
    expect(res.map((r) => r.status)).toEqual(Array(8).fill(200))
    const bodies = await Promise.all(res.map(bytesOf))
    for (const b of bodies) expect(b.equals(fakePng('gated'))).toBe(true)
  })

  it('之后的请求命中缓存，不再渲染', async () => {
    const render = fakeRender()
    const deps = createBrandDeps({ render })
    await handleBrandOgRequest(req(), deps)
    await handleBrandOgRequest(req(), deps)
    await handleBrandOgRequest(req(), deps)
    expect(render).toHaveBeenCalledTimes(1)
  })

  it('真渲染：两次调用只渲染一次，字节完全相同，是 1200×630 的 PNG', async () => {
    const real = vi.fn(renderBrandCard)
    const deps = createBrandDeps({ render: real })
    const a = await bytesOf(await handleBrandOgRequest(req(), deps))
    const b = await bytesOf(await handleBrandOgRequest(req(), deps))
    expect(real).toHaveBeenCalledTimes(1)
    expect(a.equals(b)).toBe(true)
    expect(a.subarray(0, 8).equals(PNG_MAGIC)).toBe(true)
    expect([a.readUInt32BE(16), a.readUInt32BE(20)]).toEqual([1200, 630])
  })

  it('渲染失败不缓存：同时在途的请求都得到 500，下一次请求重试并恢复', async () => {
    let calls = 0
    const render = vi.fn(async () => {
      calls++
      await new Promise((r) => setTimeout(r, 10))
      if (calls === 1) throw new Error('boom')
      return { png: fakePng('ok'), width: 1200, height: 630, overflows: [] }
    })
    const deps = createBrandDeps({ render })
    const first = await Promise.all([handleBrandOgRequest(req(), deps), handleBrandOgRequest(req(), deps)])
    expect(first.map((r) => r.status)).toEqual([500, 500])
    expect(render).toHaveBeenCalledTimes(1)
    const again = await handleBrandOgRequest(req(), deps)
    expect(again.status).toBe(200)
    expect(render).toHaveBeenCalledTimes(2)
  })

  it('SingleFlight：key 变了就重做，同 key 共用；make 同步抛错也只表现为拒绝', async () => {
    const sf = new SingleFlight<number>()
    const make = vi.fn(async () => 1)
    await Promise.all([sf.get('a', make), sf.get('a', make)])
    expect(make).toHaveBeenCalledTimes(1)
    await sf.get('b', make)
    expect(make).toHaveBeenCalledTimes(2)
    await expect(
      sf.get('c', () => {
        throw new Error('sync')
      }),
    ).rejects.toThrow('sync')
    await expect(sf.get('c', async () => 3)).resolves.toBe(3)
  })
})

describe('品牌图路由逻辑：响应头与条件请求', () => {
  it('200：image/png，Cache-Control 一天，ETag 是内容指纹，Content-Length 对得上', async () => {
    const png = fakePng('len')
    const res = await handleBrandOgRequest(req(), createBrandDeps({ render: fakeRender(png) }))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400')
    const { renderable } = await loadCardFonts()
    expect(res.headers.get('etag')).toBe(`"${brandFingerprint(buildBrandModel(renderable))}"`)
    expect(res.headers.get('content-length')).toBe(String(png.length))
    expect((await bytesOf(res)).equals(png)).toBe(true)
  })

  it('If-None-Match 命中回 304：没有正文、带 ETag 与缓存头，而且不渲染（冷启动也一样）', async () => {
    const etag = (await handleBrandOgRequest(req(), createBrandDeps({ render: fakeRender() }))).headers.get('etag')!
    const render = fakeRender()
    const res = await handleBrandOgRequest(req({ headers: { 'if-none-match': etag } }), createBrandDeps({ render }))
    expect(res.status).toBe(304)
    expect(res.headers.get('etag')).toBe(etag)
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400')
    expect((await bytesOf(res)).length).toBe(0)
    expect(render).not.toHaveBeenCalled()
  })

  it('弱校验、多个候选、星号都算命中；不匹配的回 200', async () => {
    const deps = createBrandDeps({ render: fakeRender() })
    const etag = (await handleBrandOgRequest(req(), deps)).headers.get('etag')!
    const status = async (v: string) => (await handleBrandOgRequest(req({ headers: { 'if-none-match': v } }), deps)).status
    expect(await status(`W/${etag}`)).toBe(304)
    expect(await status(`"zzz", ${etag}`)).toBe(304)
    expect(await status('*')).toBe(304)
    expect(await status('"zzz"')).toBe(200)
    expect(await status('')).toBe(200)
  })

  it('etagMatches：空值不命中', () => {
    expect(etagMatches(null, '"a"')).toBe(false)
    expect(etagMatches('"a"', '"a"')).toBe(true)
    expect(etagMatches('"b"', '"a"')).toBe(false)
  })
})

describe('品牌图路由逻辑：失败给中文纯文本 500', () => {
  const isChinesePlain500 = async (res: Response) => {
    expect(res.status).toBe(500)
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.text()).toMatch(/[一-鿿]/)
  }

  it('渲染抛错', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await isChinesePlain500(await handleBrandOgRequest(req(), createBrandDeps({ render: vi.fn(async () => Promise.reject(new Error('x'))) })))
    spy.mockRestore()
  })

  it('字体找不到', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const loadRenderable = async () => {
      throw new Error('找不到分享卡字体')
    }
    await isChinesePlain500(await handleBrandOgRequest(req(), createBrandDeps({ render: fakeRender(), loadRenderable })))
    spy.mockRestore()
  })

  it('字体里一个站名用字都没有', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await isChinesePlain500(await handleBrandOgRequest(req(), createBrandDeps({ render: fakeRender(), loadRenderable: async () => new Set('abc') })))
    spy.mockRestore()
  })
})

describe('真路由文件 app/api/brand/og.png/route.ts', () => {
  it('GET 返回 PNG；带 ETag 再来回 304；两次响应字节相同', async () => {
    const a = await GET(req())
    expect(a.status).toBe(200)
    expect(a.headers.get('content-type')).toBe('image/png')
    const body = await bytesOf(a)
    expect([body.readUInt32BE(16), body.readUInt32BE(20)]).toEqual([1200, 630])
    const b = await GET(req())
    expect((await bytesOf(b)).equals(body)).toBe(true)
    const c = await GET(req({ headers: { 'if-none-match': a.headers.get('etag')! } }))
    expect(c.status).toBe(304)
  })
})
