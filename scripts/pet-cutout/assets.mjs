// 抠图用的 onnxruntime-web 运行时：从 node_modules 复制到 public/pet-cutout/v1/，只从本站加载。
// 复制出来的文件不进 git（约 15 MB）；predev / prebuild / pree2e 和 dev:mock 都会跑这里。
// 模型 u2netp.onnx 和 worker.js 是进仓库的。换运行时版本时把目录名 v1 一起换掉（那个目录按长期缓存发）。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

export const RUNTIME_FILES = ['ort.wasm.min.js', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']

export function ensurePetCutoutAssets(root = ROOT, log = console.log) {
  const from = path.join(root, 'node_modules', 'onnxruntime-web', 'dist')
  const to = path.join(root, 'public', 'pet-cutout', 'v1')
  fs.mkdirSync(to, { recursive: true })
  let copied = 0
  for (const name of RUNTIME_FILES) {
    const src = path.join(from, name)
    const dst = path.join(to, name)
    let data = fs.readFileSync(src)
    if (name === 'ort.wasm.min.js') {
      // 运行时里有一条写在报错文字里的外链，改成纯文字，外域静态检测（check:external）才过得去
      data = Buffer.from(data.toString('utf8').replace('https://web.dev/cross-origin-isolation-guide/', 'the web.dev cross-origin isolation guide'))
    }
    if (fs.existsSync(dst) && fs.readFileSync(dst).equals(data)) continue
    fs.writeFileSync(dst, data)
    copied++
  }
  if (copied) log(`[pet-cutout] 复制了 ${copied} 个运行时文件`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) ensurePetCutoutAssets()
