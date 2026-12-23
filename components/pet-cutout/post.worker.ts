// 抠图后处理线程：把推理之后那一大段浮点运算（matte.ts 的 postprocess）从主线程搬出来。
// 只做纯计算：不取任何地址、不写日志，照片像素只在这里的内存里经过。协议见 post.ts。
import { postprocess } from './matte'

interface Request {
  rgba: ArrayBuffer
  w: number
  h: number
  raw: Float32Array
}

self.onmessage = (event: MessageEvent<Request>) => {
  try {
    const { rgba, w, h, raw } = event.data
    const cutout = postprocess(new Uint8ClampedArray(rgba), w, h, raw)
    self.postMessage({ cutout }, { transfer: cutout ? [cutout.rgba.buffer] : [] })
  } catch (err) {
    self.postMessage({ error: String((err as Error | undefined)?.message ?? err) })
  }
}
