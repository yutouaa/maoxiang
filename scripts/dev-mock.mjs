// npm run dev:mock：不需要任何密钥，模型固定走内置假模型，把整站在本机跑起来。
// 写成 Node 脚本而不是 `MODEL_MODE=mock next dev`，因为后者在 Windows PowerShell 里不能用。
// 用法：npm run dev:mock            （默认端口 3000）
//       npm run dev:mock -- -p 3100 （其余参数原样交给 next dev）
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { ensurePetCutoutAssets } from './pet-cutout/assets.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 要求的 Node 版本范围与 package.json 的 engines 一致：>=22.13 且 <23 */
export function nodeVersionProblem(version = process.versions.node) {
  const [major, minor] = version.split('.').map(Number)
  if (major === 22 && minor >= 13) return null
  return `当前 Node 是 ${version}，需要 22.13 及以上的 22.x。请安装 Node 22 LTS（https://nodejs.org）后重试。`
}

/** 从命令行参数里取端口：-p 3100、--port 3100、--port=3100；没写就是 3000 */
export function portFromArgs(args) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '-p' || a === '--port') return Number(args[i + 1]) || 3000
    const m = /^--port=(\d+)$/.exec(a)
    if (m) return Number(m[1])
  }
  return Number(process.env.PORT) || 3000
}

function portIsFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer()
    s.once('error', () => resolve(false))
    s.once('listening', () => s.close(() => resolve(true)))
    s.listen(port)
  })
}

async function main() {
  const args = process.argv.slice(2)

  const bad = nodeVersionProblem()
  if (bad) {
    console.error(`[dev:mock] ${bad}`)
    process.exit(1)
  }
  if (!fs.existsSync(path.join(ROOT, 'node_modules', 'next'))) {
    console.error('[dev:mock] 还没安装依赖，请先运行：npm ci')
    process.exit(1)
  }

  const port = portFromArgs(args)
  if (!(await portIsFree(port))) {
    console.error(`[dev:mock] 端口 ${port} 已被占用。换一个端口：npm run dev:mock -- -p ${port + 1}`)
    process.exit(1)
  }

  // 分享卡字体子集不进仓库，首次启动要生成（约十几秒），之后输入没变就跳过
  const fonts = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'fonts', 'ensure.mjs')], { cwd: ROOT, stdio: 'inherit' })
  if (fonts.status !== 0) process.exit(fonts.status ?? 1)
  ensurePetCutoutAssets(ROOT)

  // 直接用 node 启动 next 的入口，不经过 .cmd 垫片，Windows 与 Linux 行为一致
  const nextBin = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next')
  // 本机自己玩，假模型不花钱，所以日限额默认放开（反复试几十次不会撞上 429）；自己设了就按自己的
  const env = { ...process.env, MODEL_MODE: 'mock', NEXT_TELEMETRY_DISABLED: '1' }
  for (const k of ['RATE_DAILY_CREATE', 'RATE_DAILY_PHOTO', 'RATE_DAILY_READING', 'RATE_DAILY_EDIT']) env[k] ??= '0'
  console.log(`[dev:mock] 模型模式 mock，不需要任何密钥。启动后打开 http://localhost:${port}`)
  const child = spawn(process.execPath, [nextBin, 'dev', ...args], { cwd: ROOT, env, stdio: 'inherit' })

  const stop = () => child.kill('SIGTERM')
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  child.on('exit', (code, signal) => process.exit(code ?? (signal ? 0 : 1)))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => {
    console.error(`[dev:mock] ${e instanceof Error ? e.message : e}`)
    process.exit(1)
  })
}
