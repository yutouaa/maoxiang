import { createHash } from 'node:crypto'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { boxMean, postprocess } from '@/components/pet-cutout/matte'
import { startPost } from '@/components/pet-cutout/post'
import { blankRaw, makeScene } from './scene'

// 回归：推理之后的全部计算（蒙版放大、导向滤波、清零碎、去旧背景色、按外框裁）输出必须逐位不变。
// 期望值是用搬进后处理线程之前的写法（make.ts 里内联的整段计算 + 逐列滑的 boxMean）在同一批假场景上算出来的，
// 见 docs/pet-cutout.md「后处理」。以后谁改了这段数学，这里会红。
const sha = (a: Uint8ClampedArray) => createHash('sha256').update(a).digest('hex')

const CASES = [
  { w: 640, h: 480, seed: 1, box: [390, 371], sha: '5665178325b136d8' },
  { w: 333, h: 250, seed: 7, box: [203, 193], sha: '5ccddee6d5e52546' },
  { w: 1280, h: 960, seed: 3, box: [780, 742], sha: 'b837e21c1885506d' },
] as const

describe('抠图后处理：输出逐位不变', () => {
  it.each(CASES)('$w×$h：外框 $box，像素哈希 $sha', ({ w, h, seed, box, sha: expected }) => {
    const scene = makeScene(w, h, seed)
    const out = postprocess(new Uint8ClampedArray(scene.rgba), w, h, scene.raw)!
    expect([out.width, out.height]).toEqual(box)
    expect(out.rgba).toHaveLength(out.width * out.height * 4)
    expect(sha(out.rgba).slice(0, 16)).toBe(expected)
  })

  it('什么都没认出来：不合格，返回 null', () => {
    const scene = makeScene(320, 240)
    expect(postprocess(new Uint8ClampedArray(scene.rgba), 320, 240, blankRaw())).toBeNull()
  })

  it('改的是自己交进去的那份像素，不碰别的', () => {
    const scene = makeScene(200, 150)
    const before = sha(scene.rgba)
    postprocess(new Uint8ClampedArray(scene.rgba), 200, 150, scene.raw)
    expect(sha(scene.rgba)).toBe(before)
  })
})

/** 搬动之前的 boxMean（竖向逐列滑一遍），当作标准答案 */
function boxMeanReference(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const row = y * w
    let sum = 0
    for (let x = 0; x <= Math.min(r, w - 1); x++) sum += src[row + x]
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / (Math.min(x + r, w - 1) - Math.max(x - r, 0) + 1)
      if (x + r + 1 < w) sum += src[row + x + r + 1]
      if (x - r >= 0) sum -= src[row + x - r]
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0
    for (let y = 0; y <= Math.min(r, h - 1); y++) sum += tmp[y * w + x]
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / (Math.min(y + r, h - 1) - Math.max(y - r, 0) + 1)
      if (y + r + 1 < h) sum += tmp[(y + r + 1) * w + x]
      if (y - r >= 0) sum -= tmp[(y - r) * w + x]
    }
  }
  return out
}

describe('boxMean 竖向按行推进：和逐列滑一遍逐元素相同', () => {
  it.each([
    [1280, 960, 8],
    [1280, 960, 16],
    [640, 480, 2],
    [333, 777, 5],
    [7, 5, 3],
    [5, 3, 8], // 半径比图还大
    [1, 9, 2],
    [9, 1, 2],
  ])('%i×%i，半径 %i', (w, h, r) => {
    const src = new Float32Array(w * h)
    let a = 12345
    for (let i = 0; i < src.length; i++) {
      a = (Math.imul(a, 1103515245) + 12345) >>> 0
      src[i] = (a >>> 8) / 16777216
    }
    const got = boxMean(src, w, h, r)
    const want = boxMeanReference(src, w, h, r)
    expect(Buffer.from(got.buffer).equals(Buffer.from(want.buffer))).toBe(true)
  })
})

// ---- 后处理线程：协议与退路 ----
// 在进程里模拟线程：post.worker.ts 照常加载，收到的消息用 structuredClone 按转移列表拷过去（原件的缓冲区会被掏空，和浏览器一致）。

type Scope = { onmessage?: (e: { data: unknown }) => void; postMessage: (msg: unknown, opts?: { transfer?: Transferable[] }) => void }
const scope: Scope = { postMessage: () => {} }

class FakeWorker {
  static mode: 'ok' | 'throw' | 'error-event' | 'error-reply' | 'silent' = 'ok'
  static made = 0
  static terminated = 0
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  onmessageerror: (() => void) | null = null
  constructor(readonly url: URL) {
    FakeWorker.made++
    if (FakeWorker.mode === 'throw') throw new Error('Worker 不可用')
  }
  postMessage(data: { rgba: ArrayBuffer }, transfer: Transferable[]) {
    const sent = structuredClone(data, { transfer })
    queueMicrotask(() => {
      if (FakeWorker.mode === 'silent') return
      if (FakeWorker.mode === 'error-event') return void this.onerror?.()
      if (FakeWorker.mode === 'error-reply') return void this.onmessage?.({ data: { error: 'boom' } })
      scope.postMessage = (msg, opts) => {
        const back = structuredClone(msg, { transfer: opts?.transfer })
        queueMicrotask(() => this.onmessage?.({ data: back }))
      }
      scope.onmessage?.({ data: sent })
    })
  }
  terminate() {
    FakeWorker.terminated++
  }
}

describe('后处理线程', () => {
  beforeAll(async () => {
    vi.stubGlobal('self', scope)
    await import('@/components/pet-cutout/post.worker')
    expect(scope.onmessage).toBeTypeOf('function')
  })
  afterEach(() => {
    vi.useRealTimers()
    FakeWorker.mode = 'ok'
    FakeWorker.made = 0
    FakeWorker.terminated = 0
    vi.unstubAllGlobals()
    vi.stubGlobal('self', scope)
  })

  const scene = makeScene(320, 240, 5)
  const expected = () => postprocess(new Uint8ClampedArray(scene.rgba), 320, 240, scene.raw)!
  const grabber = () => {
    const grab = vi.fn(() => new Uint8ClampedArray(scene.rgba))
    return grab
  }

  it('线程里算出的和本线程算出的逐位相同，像素是转移过去的', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const grab = grabber()
    const job = startPost()
    const got = (await job.run(grab, 320, 240, scene.raw))!
    job.close()
    const want = expected()
    expect([got.width, got.height]).toEqual([want.width, want.height])
    expect(Buffer.from(got.rgba).equals(Buffer.from(want.rgba))).toBe(true)
    expect(grab).toHaveBeenCalledTimes(1)
    expect(scene.raw).toHaveLength(320 * 320) // 蒙版是拷过去的，本线程这份还在
    expect(FakeWorker.made).toBe(1)
    expect(FakeWorker.terminated).toBe(1)
  })

  it('线程里判为不合格：返回 null', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const job = startPost()
    expect(await job.run(grabber(), 320, 240, blankRaw())).toBeNull()
    job.close()
  })

  it.each(['throw', 'error-event', 'error-reply'] as const)('线程不可用（%s）：在本线程用同一个函数算，重新取像素，结果相同', async (mode) => {
    FakeWorker.mode = mode
    vi.stubGlobal('Worker', FakeWorker)
    const grab = grabber()
    const job = startPost()
    const got = (await job.run(grab, 320, 240, scene.raw))!
    job.close()
    expect(Buffer.from(got.rgba).equals(Buffer.from(expected().rgba))).toBe(true)
    expect(grab).toHaveBeenCalledTimes(mode === 'throw' ? 1 : 2)
  })

  it('线程一直没回音：到时候放弃，本线程算', async () => {
    vi.useFakeTimers()
    FakeWorker.mode = 'silent'
    vi.stubGlobal('Worker', FakeWorker)
    const job = startPost()
    const pending = job.run(grabber(), 320, 240, scene.raw)
    await vi.advanceTimersByTimeAsync(30_001)
    const got = (await pending)!
    expect(Buffer.from(got.rgba).equals(Buffer.from(expected().rgba))).toBe(true)
    expect(FakeWorker.terminated).toBe(1)
  })

  it('没有 Worker 这个东西：照样在本线程算', async () => {
    vi.stubGlobal('Worker', undefined)
    const job = startPost()
    const got = (await job.run(grabber(), 320, 240, scene.raw))!
    expect(Buffer.from(got.rgba).equals(Buffer.from(expected().rgba))).toBe(true)
  })
})
