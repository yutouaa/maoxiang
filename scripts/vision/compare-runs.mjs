#!/usr/bin/env node
// 把同一批照片上不同 JSON 方式、不同模型的评测结果并排汇总成表（T4-2 用）。
// 输入：run-eval.mjs 写在 .cache/vision-eval/runs/ 的文件，标签约定为 <前缀>-<任务>-<方式>，例如 t42-extract-object。
//
// 用法：node scripts/vision/compare-runs.mjs --prefix t42 [--markdown] [--out 文件]
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs, percentile, repoRoot } from './lib/boot.mjs'

const args = parseArgs()
const prefix = String(args.prefix ?? 't42')
const dir = path.join(repoRoot, '.cache', 'vision-eval', 'runs')
const modes = ['prompt', 'object', 'schema']
const tasks = ['extract', 'inspect']

function latest(tag) {
  const files = fs.readdirSync(dir).filter((f) => f.startsWith(`${tag}-20`)).sort()
  if (!files.length) return null
  return JSON.parse(fs.readFileSync(path.join(dir, files[files.length - 1]), 'utf8'))
}

const pct = (n, d) => (d ? Math.round((100 * n) / d) : null)
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)

const out = { prefix, rows: [], agreement: {} }
const runs = {}
for (const task of tasks) for (const mode of modes) {
  const run = latest(`${prefix}-${task}-${mode}`)
  if (!run) continue
  runs[`${task}-${mode}`] = run
  for (const model of run.summary.options.models) {
    const rs = run.records.filter((r) => r.model === model)
    const lat = rs.filter((r) => r.ok).map((r) => r.ms)
    const row = {
      task, mode, model, n: rs.length,
      okPct: pct(rs.filter((r) => r.ok).length, rs.length),
      validPct: pct(rs.filter((r) => r.valid).length, rs.length),
      // 严格 JSON：整段输出就是合法 JSON（没有围栏、没有说明文字）。记录里只存了 parsed 与 fenced，这里按「解析成功且无围栏」近似。
      strictPct: pct(rs.filter((r) => r.parsed && !r.fenced).length, rs.length),
      fencedPct: pct(rs.filter((r) => r.fenced).length, rs.length),
      extraKeyPct: pct(rs.filter((r) => r.extraKeys.length).length, rs.length),
      errors: [...new Set(rs.map((r) => r.error).filter(Boolean))],
      p50: percentile(lat, 50), p95: percentile(lat, 95), max: lat.length ? Math.max(...lat) : null,
      promptTokens: Math.round(mean(rs.map((r) => r.usage.prompt).filter((x) => x != null)) ?? 0),
      completionTokens: Math.round(mean(rs.map((r) => r.usage.completion).filter((x) => x != null)) ?? 0),
      reasoningTokens: Math.round(mean(rs.map((r) => r.usage.reasoning)) ?? 0),
    }
    if (task === 'inspect') {
      const valid = rs.filter((r) => r.decision)
      const pos = valid.filter((r) => r.role === 'A')
      const neg = valid.filter((r) => ['B', 'C', 'D', 'E', 'F'].includes(r.role))
      row.negativeRejectPct = pct(neg.filter((r) => !r.decision.acceptLenient).length, neg.length)
      row.positiveFalseRejectPct = pct(pos.filter((r) => !r.decision.acceptLenient).length, pos.length)
      row.negN = neg.length
      row.posN = pos.length
    }
    out.rows.push(row)
  }
}

// 抽取：同一模型不同 JSON 方式之间、同一方式不同模型之间，逐特征取值一致的比例
function outputsById(run, model) {
  const m = new Map()
  for (const r of run.records) if (r.model === model && r.valid && r.rep === 0) m.set(r.id, r.output)
  return m
}
function agree(a, b) {
  const feats = new Set()
  const per = {}
  for (const [id, oa] of a) {
    const ob = b.get(id)
    if (!ob) continue
    for (const k of Object.keys(oa)) {
      feats.add(k)
      per[k] ??= { n: 0, same: 0 }
      per[k].n++
      if (oa[k] === ob[k]) per[k].same++
    }
  }
  const all = Object.values(per).reduce((s, v) => ({ n: s.n + v.n, same: s.same + v.same }), { n: 0, same: 0 })
  return { overallPct: pct(all.same, all.n), perFeature: Object.fromEntries(Object.entries(per).map(([k, v]) => [k, pct(v.same, v.n)])) }
}
const exModels = runs['extract-object']?.summary.options.models ?? []
for (const model of exModels) {
  for (const [m1, m2] of [['prompt', 'object'], ['object', 'schema'], ['prompt', 'schema']]) {
    const a = runs[`extract-${m1}`], b = runs[`extract-${m2}`]
    if (a && b) out.agreement[`${model}: ${m1} vs ${m2}`] = agree(outputsById(a, model), outputsById(b, model))
  }
}
if (exModels.length === 2) {
  for (const mode of modes) {
    const r = runs[`extract-${mode}`]
    if (r) out.agreement[`${mode}: ${exModels[0]} vs ${exModels[1]}`] = agree(outputsById(r, exModels[0]), outputsById(r, exModels[1]))
  }
}

if (args.markdown) {
  const L = []
  for (const task of tasks) {
    const rows = out.rows.filter((r) => r.task === task)
    if (!rows.length) continue
    L.push(`\n### ${task}\n`)
    const head = task === 'inspect'
      ? '| 方式 | 模型 | 次数 | 成功 | 合法 | 围栏 | 多余键 | p50 ms | p95 ms | max ms | 反例拒绝 | 正例误拒 |\n|---|---|---|---|---|---|---|---|---|---|---|---|'
      : '| 方式 | 模型 | 次数 | 成功 | 合法 | 围栏 | 多余键 | p50 ms | p95 ms | max ms | 输入 token | 输出 token |\n|---|---|---|---|---|---|---|---|---|---|---|---|'
    L.push(head)
    for (const r of rows) {
      const tail = task === 'inspect' ? `${r.negativeRejectPct}%（n=${r.negN}） | ${r.positiveFalseRejectPct}%（n=${r.posN}）` : `${r.promptTokens} | ${r.completionTokens}`
      L.push(`| ${r.mode} | ${r.model} | ${r.n} | ${r.okPct}% | ${r.validPct}% | ${r.fencedPct}% | ${r.extraKeyPct}% | ${r.p50} | ${r.p95} | ${r.max} | ${tail} |`)
    }
  }
  L.push('\n### 抽取结果一致性（每图第 1 次输出，逐特征取值相同的比例）\n')
  L.push('| 对比 | 总体 | 各特征 |\n|---|---|---|')
  for (const [k, v] of Object.entries(out.agreement)) L.push(`| ${k} | ${v.overallPct}% | ${Object.entries(v.perFeature).map(([f, p]) => `${f} ${p}%`).join('，')} |`)
  console.log(L.join('\n'))
} else {
  console.log(JSON.stringify(out, null, 2))
}
if (args.out) fs.writeFileSync(path.resolve(String(args.out)), JSON.stringify(out, null, 2))
