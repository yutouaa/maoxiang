// 冒烟：把整站起起来，逐条请求 scripts/smoke/checks.mjs 里的清单，再关掉。
//   node scripts/smoke.mjs --mode=dev     用 dev:mock 启动（用户本机跑的就是这条路径）
//   node scripts/smoke.mjs --mode=start   用 next start 启动（需要先 npm run build）
// 可选：--port=3200、--timeout=240（等启动的秒数）。无需任何密钥，模型固定为 mock。
import { CHECKS } from './smoke/checks.mjs'
import { runFlow } from './smoke/flow.mjs'
import { startServer } from './lib/server.mjs'

const opt = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = /^--([^=]+)=(.*)$/.exec(a)
    return m ? [m[1], m[2]] : [a.replace(/^--/, ''), 'true']
  }),
)
const mode = opt.mode ?? 'dev'
const port = Number(opt.port ?? 3200)
const timeoutMs = Number(opt.timeout ?? 240) * 1000
const base = `http://127.0.0.1:${port}`

const server = startServer({ mode, port, timeoutMs })

async function runCheck(c) {
  const t0 = Date.now()
  const r = await fetch(base + c.path, { signal: AbortSignal.timeout(60_000), redirect: 'manual' })
  const body = c.contains ? await r.text() : await r.arrayBuffer().then(() => '')
  const ok = []
  const allowed = [].concat(c.status)
  if (!allowed.includes(r.status)) ok.push(`状态码 ${r.status}，期望 ${allowed.join('/')}`)
  if (c.type && !(r.headers.get('content-type') ?? '').includes(c.type)) ok.push(`Content-Type 是 ${r.headers.get('content-type')}，期望含 ${c.type}`)
  if (c.contains && !body.includes(c.contains)) ok.push(`正文里没有「${c.contains}」`)
  if (c.header) {
    const [name, frag] = c.header
    if (!(r.headers.get(name) ?? '').includes(frag)) ok.push(`响应头 ${name} 里没有「${frag}」`)
  }
  return { problems: ok, ms: Date.now() - t0 }
}

let failed = 0
try {
  console.log(`[smoke] 模式 ${mode}，端口 ${port}，启动中……`)
  const ready = await server.ready()
  console.log(`[smoke] 服务就绪，用时 ${(ready / 1000).toFixed(1)} 秒`)
  for (const c of CHECKS) {
    const { problems, ms } = await runCheck(c)
    if (problems.length) {
      failed++
      console.log(`  ✗ ${c.name}  ${c.path}\n      ${problems.join('\n      ')}`)
    } else console.log(`  ✓ ${c.name}  ${c.path}  (${ms} ms)`)
  }
  console.log('[smoke] 主流程（建结果、解读、读回、分享卡、缓存、删除）')
  for (const r of await runFlow(base)) {
    if (r.problems.length) {
      failed++
      console.log(`  ✗ ${r.name}\n      ${r.problems.join('\n      ')}`)
    } else console.log(`  ✓ ${r.name}  (${r.ms} ms)`)
  }
} catch (e) {
  failed++
  console.error(`[smoke] ${e instanceof Error ? e.message : e}`)
  console.error('---- 服务输出（末尾）----\n' + server.output())
} finally {
  server.stop()
}
console.log(failed ? `[smoke] 失败 ${failed} 项` : '[smoke] 全部通过')
process.exit(failed ? 1 : 0)
