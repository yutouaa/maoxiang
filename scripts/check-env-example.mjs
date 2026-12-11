// 检查 .env.example 与代码实际读的环境变量是否一致，防止「文档写一套、代码读另一套」。
//  - 业务代码（lib、app、components）读了、但 .env.example 里没有的变量：报错；
//  - .env.example 里有、代码里没人读的变量：警告；lib/platform/config.ts 落地后升级为报错。
// 开发与测试用的开关（DEV_ONLY）不要求写进 .env.example，但要在这里登记并写明用途。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SCAN_DIRS = ['lib', 'app', 'components']
const EXT = /\.(ts|tsx|mjs|js)$/

/** 平台、构建、测试用的变量：不属于「用户要配置的东西」 */
export const DEV_ONLY = {
  NODE_ENV: 'Node 与 Next 自己设置',
  CI: '持续集成环境标记',
  PORT: 'next 的监听端口，也可以用 -p 传',
  CARD_FONT_DIR: '分享卡字体目录，仅测试与脚本覆盖用',
  SPECIES_DIR: '物种包目录，仅测试覆盖用',
  SPECIES_INCLUDE_FIXTURES: '让狗桩物种可见，仅测试用',
}

/** 从源码文本里取出读取的环境变量名：process.env.X、env.X、env['X'] */
export function envNamesIn(source) {
  const names = new Set()
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
  for (const m of stripped.matchAll(/\b(?:process\.)?env\.([A-Z][A-Z0-9_]*)\b/g)) names.add(m[1])
  for (const m of stripped.matchAll(/\b(?:process\.)?env\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]/g)) names.add(m[1])
  return names
}

/** .env.example 里出现的变量名，含被注释掉的示例行（# NAME=...） */
export function exampleNames(text) {
  const names = new Set()
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*#?\s*([A-Z][A-Z0-9_]*)\s*=/.exec(line)
    if (m) names.add(m[1])
  }
  return names
}

function* walk(dir) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === 'fonts' || e.name === '__baselines__') continue
      yield* walk(full)
    } else if (EXT.test(e.name) && !/\.test\.[tj]sx?$/.test(e.name)) yield full
  }
}

export function checkEnv(root = ROOT) {
  const used = new Map() // 变量名 → 首个读取它的文件
  for (const d of SCAN_DIRS) {
    for (const f of walk(path.join(root, d))) {
      for (const n of envNamesIn(fs.readFileSync(f, 'utf8'))) if (!used.has(n)) used.set(n, path.relative(root, f).split(path.sep).join('/'))
    }
  }
  const example = exampleNames(fs.readFileSync(path.join(root, '.env.example'), 'utf8'))
  // 配置模块可能用校验库按键名读取整个 process.env（不会出现 process.env.X 的写法），
  // 所以配置模块里出现的大写带下划线的词，也算「有人读」。
  const configFile = path.join(root, 'lib', 'platform', 'config.ts')
  const strict = fs.existsSync(configFile)
  const viaConfig = new Set(strict ? [...fs.readFileSync(configFile, 'utf8').matchAll(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g)].map((m) => m[0]) : [])
  const missing = [...used].filter(([n]) => !(n in DEV_ONLY) && !example.has(n)).map(([n, f]) => ({ name: n, file: f }))
  const unused = [...example].filter((n) => !used.has(n) && !viaConfig.has(n))
  return { missing, unused, strict }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const r = checkEnv()
  let bad = false
  for (const m of r.missing) {
    console.error(`✗ 代码读了 ${m.name}（${m.file}），但 .env.example 里没有。请补上一行，或在 scripts/check-env-example.mjs 的 DEV_ONLY 登记用途。`)
    bad = true
  }
  for (const n of r.unused) {
    const msg = `${n} 写在 .env.example 里，但 lib、app、components 里没有人读它。`
    if (r.strict) {
      console.error(`✗ ${msg}`)
      bad = true
    } else console.warn(`! ${msg}（配置模块 lib/platform/config.ts 落地后会升级为报错）`)
  }
  if (bad) process.exit(1)
  console.log('.env.example 与代码读取的环境变量一致。')
}
