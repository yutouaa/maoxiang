// 推理之后的计算（matte.ts 的 postprocess）交给专用线程，免得选照片后主线程被占住一两秒、点击没反应。
// 线程起不来、出错、太久没回音时，就在本线程用同一个函数算：输出逐位相同，只是会卡一下。
import { postprocess, type Cutout } from './matte'

/** 线程里的计算本身只要一两秒；这个上限只防“脚本一直没载下来”这种挂死 */
const TIMEOUT_MS = 30_000

type Reply = { cutout: Cutout | null } | { error: string }

export interface PostJob {
  /**
   * 蒙版 → 抠好的主体（不合格为 null）。`grab` 每次返回一份新的 w×h 照片像素：
   * 交给线程的那份会被转移走，线程失败后退路要重新取一份。
   */
  run(grab: () => Uint8ClampedArray, w: number, h: number, raw: Float32Array): Promise<Cutout | null>
  /** 用完就关（线程不留着占内存）。可重复调用。 */
  close(): void
}

/** 开一个后处理任务。线程现在就开始加载，推理还在跑的时候它已经就绪。 */
export function startPost(): PostJob {
  let worker: Worker | null = null
  try {
    worker = new Worker(new URL('./post.worker.ts', import.meta.url))
  } catch {
    worker = null // 不支持 Worker，或被策略拦下
  }
  const close = () => {
    worker?.terminate()
    worker = null
  }
  return {
    close,
    async run(grab, w, h, raw) {
      if (worker) {
        try {
          return await viaWorker(worker, grab(), w, h, raw)
        } catch {
          close()
        }
      }
      return postprocess(grab(), w, h, raw)
    },
  }
}

function viaWorker(worker: Worker, rgba: Uint8ClampedArray, w: number, h: number, raw: Float32Array): Promise<Cutout | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS)
    const settle = (fn: () => void) => {
      clearTimeout(timer)
      fn()
    }
    worker.onmessage = (e: MessageEvent<Reply>) => settle(() => ('error' in e.data ? reject(new Error(e.data.error)) : resolve(e.data.cutout)))
    worker.onerror = () => settle(() => reject(new Error('worker')))
    worker.onmessageerror = () => settle(() => reject(new Error('worker')))
    // 像素转移过去（不拷贝）；蒙版只有 400 KB，拷一份，退路还要用
    worker.postMessage({ rgba: rgba.buffer, w, h, raw }, [rgba.buffer])
  })
}
