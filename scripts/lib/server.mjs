// 起一个本机服务（mock 模型、内存库、不限额），等它就绪，用完整棵进程树关掉。
// smoke.mjs 与 screenshots.mjs 共用。
import { spawn, spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

/** mode：dev 用 dev:mock 启动（用户本机跑的就是这条路径），start 用 next start（需要先 npm run build） */
export function startServer({ mode = 'dev', port = 3200, timeoutMs = 240_000 } = {}) {
  const nextBin = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next')
  const [cmd, args] =
    mode === 'start'
      ? [process.execPath, [nextBin, 'start', '-p', String(port), '-H', '127.0.0.1']]
      : [process.execPath, [path.join(ROOT, 'scripts', 'dev-mock.mjs'), '-p', String(port), '-H', '127.0.0.1']]
  const base = `http://127.0.0.1:${port}`

  const server = spawn(cmd, args, {
    cwd: ROOT,
    // 内存库：不留文件、不留记录；日限额设 0（不限），免得反复冒烟撞上 429
    env: { ...process.env, MODEL_MODE: 'mock', NEXT_TELEMETRY_DISABLED: '1', DATABASE_PATH: ':memory:', RATE_DAILY_CREATE: '0', RATE_DAILY_PHOTO: '0', RATE_DAILY_READING: '0', RATE_DAILY_EDIT: '0', AUTH_REQUIRE_LOGIN: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  })
  let log = ''
  for (const s of [server.stdout, server.stderr]) s.on('data', (d) => (log = (log + d).slice(-6000)))
  let exited = null
  server.on('exit', (code) => (exited = code ?? 0))

  /** 连同子进程一起关掉：Windows 用 taskkill 杀进程树，其他平台杀进程组 */
  function stop() {
    if (server.pid == null || exited !== null) return
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' })
    else {
      try {
        process.kill(-server.pid, 'SIGTERM')
      } catch {
        /* 已经退出 */
      }
    }
  }
  process.on('exit', stop)
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130))

  async function ready() {
    const t0 = Date.now()
    while (Date.now() - t0 < timeoutMs) {
      if (exited !== null) throw new Error(`服务提前退出（退出码 ${exited}）`)
      try {
        const r = await fetch(`${base}/`, { signal: AbortSignal.timeout(15_000) })
        if (r.status < 500) return Date.now() - t0
      } catch {
        /* 还没起来 */
      }
      await new Promise((r) => setTimeout(r, 1000))
    }
    throw new Error(`等了 ${timeoutMs / 1000} 秒服务还没就绪`)
  }

  return { base, ready, stop, output: () => log }
}
