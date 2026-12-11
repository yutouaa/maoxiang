// 启动辅助：环境变量加载、代理自举。
// 只依赖 Node 内置模块，Windows 与 Linux 通用；绝不打印任何环境变量的值。
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

/** 解析 dotenv 文本：KEY=VALUE，支持 # 注释与成对引号，不做变量展开。 */
export function parseEnv(text) {
  const out = {}
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!m || line.trimStart().startsWith('#')) continue
    let v = m[2]
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1)
    out[m[1]] = v
  }
  return out
}

/** 依次读仓库根的 .env.local、.env；已存在的进程环境变量优先。 */
export function loadEnv() {
  for (const name of ['.env.local', '.env']) {
    const file = path.join(repoRoot, name)
    if (!fs.existsSync(file)) continue
    for (const [k, v] of Object.entries(parseEnv(fs.readFileSync(file, 'utf8')))) {
      if (process.env[k] === undefined) process.env[k] = v
    }
  }
}

/**
 * 看图配置：VISION_* 缺省取 LLM_*（与计划 2.6 一致）。
 * 缺必需项时抛出中文错误，只列变量名，不含任何值。
 */
export function visionConfig(env = process.env) {
  const pick = (a, b) => env[a] || env[b] || ''
  const cfg = {
    baseUrl: pick('VISION_BASE_URL', 'LLM_BASE_URL'),
    apiKey: pick('VISION_API_KEY', 'LLM_API_KEY'),
    model: pick('VISION_MODEL', 'LLM_MODEL'),
  }
  const missing = []
  if (!cfg.baseUrl) missing.push('VISION_BASE_URL（或 LLM_BASE_URL）')
  if (!cfg.apiKey) missing.push('VISION_API_KEY（或 LLM_API_KEY）')
  if (!cfg.model) missing.push('VISION_MODEL（或 LLM_MODEL）')
  if (missing.length) {
    throw new Error(`缺少环境变量：${missing.join('、')}。把中转站配置复制成仓库根的 .env.local 后重试。`)
  }
  return cfg
}

/**
 * Node 22 的 fetch 默认不读 HTTPS_PROXY。若环境里设了代理且没开 NODE_USE_ENV_PROXY，
 * 就带上该变量重新拉起自己（开发容器需要；用户的 Windows 本机通常没有代理，此函数什么也不做）。
 */
export function ensureProxy() {
  if (!process.env.HTTPS_PROXY && !process.env.https_proxy) return
  if (process.env.NODE_USE_ENV_PROXY === '1') return
  const r = spawnSync(process.execPath, process.argv.slice(1), {
    stdio: 'inherit',
    env: { ...process.env, NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' },
  })
  process.exit(r.status ?? 1)
}

/** 命令行参数：--key value、--flag（布尔）、--key=value。 */
export function parseArgs(argv = process.argv.slice(2)) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) { out._.push(a); continue }
    const eq = a.indexOf('=')
    if (eq > 0) { out[a.slice(2, eq)] = a.slice(eq + 1); continue }
    const next = argv[i + 1]
    if (next !== undefined && !next.startsWith('--')) { out[a.slice(2)] = next; i++ } else out[a.slice(2)] = true
  }
  return out
}

export function percentile(values, p) {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))
  return s[idx]
}
