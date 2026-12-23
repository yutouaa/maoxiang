// 出图限流：只对「缓存未命中、真要渲染」的请求计数，命中缓存和 304 不占额度。
// 额度按 IP 的滑动窗口计，另有全局并发上限，防止一批冷请求把单核打满。

export class WindowLimiter {
  private hits = new Map<string, number[]>()
  constructor(
    private limit: number,
    private windowMs: number,
    private now: () => number = Date.now,
  ) {}

  /** 返回 null 表示放行；否则返回需要等待的秒数 */
  take(key: string): number | null {
    const t = this.now()
    const arr = (this.hits.get(key) ?? []).filter((x) => t - x < this.windowMs)
    if (arr.length >= this.limit) {
      this.hits.set(key, arr)
      return Math.max(1, Math.ceil((arr[0] + this.windowMs - t) / 1000))
    }
    arr.push(t)
    this.hits.set(key, arr)
    if (this.hits.size > 5000) this.prune(t)
    return null
  }

  private prune(t: number) {
    for (const [k, v] of this.hits) if (v.every((x) => t - x >= this.windowMs)) this.hits.delete(k)
  }
}

/** 渲染排队最多容纳多少个等名额的任务；再多就直接回 503，别让请求无限排下去。每张图约 0.3 秒、同时 2 个，16 个排队约 2.5 秒清完。 */
export const MAX_RENDER_QUEUE = 16
/** 排队满时给客户端的 Retry-After（秒） */
export const BUSY_RETRY_AFTER_SECONDS = 5

/** 排队等到名额之后，发现已经没人要这张图了：不渲，直接放弃。 */
export class SkippedError extends Error {
  constructor() {
    super('没有人再等这张图，跳过渲染')
    this.name = 'SkippedError'
  }
}

/** 按名字判断：生产构建里同一个类可能被打进不同 chunk，instanceof 靠不住 */
export const isSkipped = (e: unknown): boolean => (e as { name?: unknown } | null)?.name === 'SkippedError'

/** 简单信号量：同时最多 max 个渲染，其余排队。 */
export class Semaphore {
  private active = 0
  private waiters: (() => void)[] = []
  constructor(private max: number) {}

  /** 正在排队、还没拿到名额的任务数（不含正在跑的） */
  get waiting(): number {
    return this.waiters.length
  }

  /**
   * 拿到名额后执行 fn。
   * 传了 stillWanted 时：排过队的任务在拿到名额之后先让出一轮事件循环，再问一次「还有人要吗」，没人要就抛 SkippedError、不渲。
   * 必须先让出一轮：名额是在上一个任务结束的那一串微任务里交出来的，客户端断开的事件还排在后面没处理，这时问 stillWanted 总是「还要」。
   * 没排过队的任务（刚到、有空位）不查：请求才刚进来，那时的断开由调用方在入口自己看。不传 stillWanted 时行为与以前完全一样。
   */
  async run<T>(fn: () => Promise<T>, stillWanted?: () => boolean): Promise<T> {
    // 名额是直接交接的（见 finally），所以排过队的任务醒来时 active 已经算上它了
    let queued = false
    if (this.active >= this.max) {
      queued = true
      await new Promise<void>((resolve) => this.waiters.push(resolve))
    } else {
      this.active++
    }
    try {
      if (queued && stillWanted) {
        await new Promise<void>((resolve) => setImmediate(resolve))
        if (!stillWanted()) throw new SkippedError()
      }
      return await fn()
    } finally {
      const next = this.waiters.shift()
      if (next) next()
      else this.active--
    }
  }
}
