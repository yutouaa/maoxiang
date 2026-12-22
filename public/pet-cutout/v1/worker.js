// 抠图推理线程：只做一件事，把 320×320 的输入张量算成同样大小的蒙版。
// 照片像素只在本机内存里经过这里；这个线程只从本站取运行时和模型，不向任何地方发送数据。
/* global ort, importScripts */
importScripts('./ort.wasm.min.js')

const base = new URL('./', self.location.href).href
ort.env.wasm.wasmPaths = base
ort.env.wasm.numThreads = 1 // 不要求跨源隔离，手机浏览器和微信内置浏览器都能跑

let session = null

async function load() {
  session ??= ort.InferenceSession.create(base + 'u2netp.onnx', { executionProviders: ['wasm'] }).catch((err) => {
    session = null // 断网之类的失败不记住，下次再试
    throw err
  })
  return session
}

self.onmessage = async (event) => {
  const { id, input } = event.data
  try {
    const s = await load()
    const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, 320, 320]) })
    const mask = Float32Array.from(out[s.outputNames[0]].data)
    self.postMessage({ id, mask }, [mask.buffer])
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) })
  }
}
