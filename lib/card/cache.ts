import crypto from 'node:crypto'
import { CARD_TEMPLATE_VERSION, type CardModel } from './types'
import type { CardVariant } from './render'

/**
 * 内容指纹：模板版本 + 契约版本 + 变体 + 渲染所需的全部数据。
 * 同一个结果编号，数据变了（比如解读刚生成完、用户改了特征）指纹就变，旧缓存自然失效；
 * 模板版本变了也失效。ETag 与内存缓存都用它。
 */
export function cardFingerprint(model: CardModel, variant: CardVariant, contractVersion: string): string {
  const payload = JSON.stringify([CARD_TEMPLATE_VERSION, contractVersion, variant, model])
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 32)
}

export interface CachedPng {
  png: Buffer
  etag: string
}

/** 很小的 LRU：Map 保持插入顺序，命中时重新插入。 */
export class PngCache {
  private map = new Map<string, CachedPng>()
  constructor(private max = 64) {}

  get(fingerprint: string): CachedPng | undefined {
    const hit = this.map.get(fingerprint)
    if (hit) {
      this.map.delete(fingerprint)
      this.map.set(fingerprint, hit)
    }
    return hit
  }

  set(fingerprint: string, value: CachedPng) {
    this.map.delete(fingerprint)
    this.map.set(fingerprint, value)
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value
      if (oldest === undefined) break
      this.map.delete(oldest)
    }
  }

  get size() {
    return this.map.size
  }
}
