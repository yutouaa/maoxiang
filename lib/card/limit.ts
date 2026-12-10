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

/** 简单信号量：同时最多 max 个渲染，其余排队。 */
export class Semaphore {
  private active = 0
  private waiters: (() => void)[] = []
  constructor(private max: number) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((resolve) => this.waiters.push(resolve))
    this.active++
    try {
      return await fn()
    } finally {
      this.active--
      this.waiters.shift()?.()
    }
  }
}
