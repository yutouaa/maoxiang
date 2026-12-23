// 推理线程的启停。第一次用到才创建（运行时加模型约 20 MB，压缩传输后约 8 MB），闲一阵就关掉还内存。

const WORKER_URL = '/pet-cutout/v1/worker.js'
/** 含首次下载的时间；超时就退回整张照片 */
const TIMEOUT_MS = 45_000
/** 推理线程在的时候渲染进程多占约 370 MB，低内存手机和内置浏览器会被杀，所以闲 15 秒就关；窗口内再换照片要重建会话（约 1 到 2 秒，模型走 HTTP 缓存） */
const IDLE_MS = 15_000

let worker: Worker | null = null
let idle: ReturnType<typeof setTimeout> | undefined
let queue: Promise<unknown> = Promise.resolve()
let seq = 0

function stop() {
  clearTimeout(idle)
  worker?.terminate()
  worker = null
}

function run(input: Float32Array): Promise<Float32Array> {
  clearTimeout(idle)
  const current = (worker ??= new Worker(WORKER_URL))
  const id = ++seq
  return new Promise<Float32Array>((resolve, reject) => {
    const finish = (err: Error | null, mask?: Float32Array) => {
      clearTimeout(timer)
      current.removeEventListener('message', onMessage)
      current.removeEventListener('error', onError)
      if (err) {
        stop()
        reject(err)
      } else {
        idle = setTimeout(stop, IDLE_MS)
        resolve(mask!)
      }
    }
    const onMessage = (e: MessageEvent<{ id: number; mask?: Float32Array; error?: string }>) => {
      if (e.data.id !== id) return
      if (e.data.mask) finish(null, e.data.mask)
      else finish(new Error(e.data.error ?? 'inference'))
    }
    const onError = () => finish(new Error('worker'))
    const timer = setTimeout(() => finish(new Error('timeout')), TIMEOUT_MS)
    current.addEventListener('message', onMessage)
    current.addEventListener('error', onError)
    current.postMessage({ id, input }, [input.buffer])
  })
}

/** 一次只跑一张。 */
export function runModel(input: Float32Array): Promise<Float32Array> {
  const next = queue.then(() => run(input))
  queue = next.catch(() => {})
  return next
}
