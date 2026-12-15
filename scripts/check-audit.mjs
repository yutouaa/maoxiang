// 依赖安全扫描（npm audit）：
//  - 生产依赖里有达到门槛（默认 high 及以上）的已知漏洞：失败（退出码 1）；
//  - 含开发依赖的全量结果只列出来供参考，不拦截（开发工具链的漏洞通常碰不到线上，且常常没有可用的修复，不能让它卡住所有 PR）；
//  - 连不上 npm 的仓库服务（npm audit 自己报错）：退出码 2，并报出被拒的主机名，不换镜像站。
// 用法：node scripts/check-audit.mjs [--level=moderate|high|critical]    也可用环境变量 AUDIT_LEVEL
// 只读 package-lock.json，不需要先 npm ci。CI 里的 audit 工作流每周一与依赖文件变动时跑它。
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

export const LEVELS = ['info', 'low', 'moderate', 'high', 'critical']
export const DEFAULT_LEVEL = 'high'

const rank = (severity) => LEVELS.indexOf(severity)

/** 解析 npm audit --json 的输出。出错（连不上、没有锁文件）时 error 有值。 */
export function parseAuditOutput(stdout) {
  let json
  try {
    json = JSON.parse(stdout)
  } catch {
    return { error: 'npm audit 没有返回 JSON' + (stdout.trim() ? `：${stdout.trim().slice(0, 200)}` : '') }
  }
  if (json && json.error) {
    const e = json.error
    // 连不上时 error 里的 summary、detail 常常是空串，原因在顶层的 message 里
    return { error: [e.code, e.summary, e.detail, json.message].filter(Boolean).join('；') || 'npm audit 报错', code: e.code }
  }
  if (!json || typeof json !== 'object' || !json.vulnerabilities || !json.metadata) return { error: 'npm audit 的输出格式不认识' }
  return { report: json }
}

const advisoryId = (url) => /GHSA-[a-z0-9-]+/i.exec(url ?? '')?.[0] ?? null

/** 把一份报告整理成列表：每个有漏洞的包一项，带标题与修复情况。 */
export function listVulnerabilities(report) {
  return Object.values(report.vulnerabilities)
    .map((v) => {
      const advisories = (v.via ?? []).filter((x) => typeof x === 'object').map((x) => ({ title: x.title, id: advisoryId(x.url) }))
      const through = (v.via ?? []).filter((x) => typeof x === 'string')
      let fix = '暂无修复'
      if (v.fixAvailable === true) fix = '可自动修复（npm audit fix）'
      else if (v.fixAvailable && typeof v.fixAvailable === 'object')
        fix = `升级到 ${v.fixAvailable.name}@${v.fixAvailable.version}${v.fixAvailable.isSemVerMajor ? '（跨大版本）' : ''}`
      return { name: v.name, severity: v.severity, direct: Boolean(v.isDirect), advisories, through, fix }
    })
    .sort((a, b) => rank(b.severity) - rank(a.severity) || a.name.localeCompare(b.name))
}

/** 生产依赖报告里达到门槛的漏洞。 */
export function blockingVulnerabilities(prodReport, level = DEFAULT_LEVEL) {
  return listVulnerabilities(prodReport).filter((v) => rank(v.severity) >= rank(level))
}

const countsLine = (report) => {
  const c = report.metadata.vulnerabilities
  const parts = [...LEVELS].reverse().filter((l) => c[l] > 0).map((l) => `${l} ${c[l]}`)
  return parts.length ? parts.join('，') : '无'
}

function describe(v) {
  const ids = v.advisories.map((a) => a.id ?? a.title).filter(Boolean)
  const what = ids.length ? ids.join('、') : v.through.length ? `经由 ${v.through.join('、')}` : ''
  return `${v.name}（${v.severity}${v.direct ? '，直接依赖' : ''}）${what ? ' ' + what : ''}；${v.fix}`
}

function runNpmAudit(args) {
  // Windows 上 npm 是 npm.cmd，需要经 shell 启动；参数都是固定的，没有外部输入
  const r = spawnSync('npm', ['audit', '--json', ...args], { encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024 })
  if (r.error) return { error: `无法运行 npm：${r.error.message}` }
  return parseAuditOutput(r.stdout ?? '')
}

export function main(argv = process.argv.slice(2), env = process.env) {
  const levelArg = argv.find((a) => a.startsWith('--level='))?.slice('--level='.length)
  const level = levelArg ?? env.AUDIT_LEVEL ?? DEFAULT_LEVEL
  if (!LEVELS.includes(level)) {
    console.error(`门槛 ${level} 不认识，可选：${LEVELS.join('、')}`)
    return 2
  }

  const prod = runNpmAudit(['--omit=dev'])
  if (prod.error) {
    console.error(`依赖扫描没能完成：${prod.error}`)
    if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|403|proxy/i.test(prod.error)) {
      console.error('npm audit 要访问 registry.npmjs.org。若该主机被网络策略拒绝，请把被拒的主机名报告给负责人，不要换镜像站。')
    }
    return 2
  }

  const blocking = blockingVulnerabilities(prod.report, level)
  const prodTotal = prod.report.metadata.dependencies.prod
  console.log(`生产依赖 ${prodTotal} 个：漏洞 ${countsLine(prod.report)}（门槛 ${level} 及以上）`)
  for (const v of listVulnerabilities(prod.report)) console.log(`  ${rank(v.severity) >= rank(level) ? '✗' : '·'} ${describe(v)}`)

  const all = runNpmAudit([])
  if (all.error) console.warn(`含开发依赖的全量扫描没能完成（不影响结论）：${all.error}`)
  else {
    const devOnly = listVulnerabilities(all.report).filter((v) => !listVulnerabilities(prod.report).some((p) => p.name === v.name))
    console.log(`含开发依赖共 ${all.report.metadata.dependencies.total} 个：漏洞 ${countsLine(all.report)}；仅开发依赖的 ${devOnly.length} 项只供参考，不拦截`)
    for (const v of devOnly) console.log(`  · ${describe(v)}`)
  }

  if (blocking.length > 0) {
    console.error(`\n生产依赖里有 ${blocking.length} 个达到 ${level} 的漏洞，请升级或评估后再合并。`)
    return 1
  }
  console.log('\n依赖扫描通过。')
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main())
