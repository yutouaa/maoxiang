// 覆盖率检查：所有项目用字都必须能被输出字体渲染，缺字清单为空，否则退出码 1（构建失败）。
//   body  字体：必须覆盖全部用字 + 一级字，没有回退。
//   title 字体：缺的字只要 body 字体有就算过（渲染时回退到 body），两者都没有才算缺字。
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { FONT_JOBS, ROOT } from './config.mjs'
import { collectCharsets } from './charset.mjs'
import { readCmap } from './cmap.mjs'

export function checkCoverage(root = ROOT) {
  const cs = collectCharsets(root)
  const jobBy = (id) => FONT_JOBS.find((j) => j.id === id)
  const load = (id) => {
    const job = jobBy(id)
    if (!fs.existsSync(job.out)) throw new Error(`缺少字体文件 ${job.out}。请运行 npm run fonts:build。`)
    return readCmap(fs.readFileSync(job.out))
  }
  const body = load('body')
  const title = load('title')
  const has = (cmap, ch) => cmap.has(ch.codePointAt(0))
  const report = { missing: [], fallback: [], bySource: {} }
  for (const ch of cs.body) if (!has(body, ch)) report.missing.push({ char: ch, why: 'body 字体缺字（用字或一级字）' })
  for (const ch of cs.title) {
    if (has(title, ch)) continue
    if (has(body, ch)) report.fallback.push(ch)
    else if (!report.missing.some((m) => m.char === ch)) report.missing.push({ char: ch, why: 'title 与 body 字体都没有' })
  }
  // 按来源文件定位缺字，方便谁改了谁补
  const missingSet = new Set(report.missing.map((m) => m.char))
  for (const [file, set] of cs.usedBySource) {
    const miss = [...set].filter((c) => missingSet.has(c))
    if (miss.length) report.bySource[file] = miss.join('')
  }
  return { ...report, counts: { used: cs.used.size, body: cs.body.size, title: cs.title.size } }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const r = checkCoverage()
    console.log(`[fonts] 用字 ${r.counts.used}；body 字符集 ${r.counts.body}；title 字符集 ${r.counts.title}；title 回退到 body 的字符 ${r.fallback.length} 个${r.fallback.length ? '（' + r.fallback.join('') + '）' : ''}`)
    if (r.missing.length) {
      console.error(`[fonts] 缺字清单（${r.missing.length}）：${r.missing.map((m) => m.char).join('')}`)
      for (const [f, chars] of Object.entries(r.bySource)) console.error(`  - ${f}：${chars}`)
      console.error('[fonts] 这些字没有字体可渲染，会显示成空白或豆腐块。请换字，或给 scripts/fonts/config.mjs 追加回退字体。')
      process.exit(1)
    }
    console.log('[fonts] 缺字清单为空。')
  } catch (e) {
    console.error(`[fonts] 检查失败：${e.message}`)
    process.exit(1)
  }
}
