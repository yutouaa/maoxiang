#!/usr/bin/env node
// 评测运行器：把测试集清单里的图送给看图模型，记录输出、延迟与用量，并汇总。
//
// 用法示例：
//   node scripts/vision/run-eval.mjs --models deepseek-flash --task inspect              # 质检：A 到 F 组的接受/拒绝
//   node scripts/vision/run-eval.mjs --models deepseek-flash --task extract --roles A --repeats 5   # 抽取：A 组每图 5 次，算一致率
//   node scripts/vision/run-eval.mjs --models deepseek-flash,deepseek-flash-economy --task both --limit 10
// 选项：
//   --task inspect|extract|both    --roles A,B,...（默认全部）   --limit N（每组最多 N 张）   --repeats N（默认 1）
//   --json-mode prompt|object|schema（默认 object）   --reasoning none|disabled|low|default（默认 none）
//   --max-tokens N（默认 1500；reasoning=default 时自动取 4000）   --concurrency N（默认 3）   --tag 名称
// 结果：.cache/vision-eval/runs/<tag>-<时间>.json（逐次调用记录 + 汇总），不进 git；汇总同时打印。
// 记录里没有图片内容，也没有 Key；图片只以清单 id 引用。
//
// 这是 T4-1 在 T1-3 的适配器落地之前的评测入口，调用经 lib/chat.mjs（形状与适配器一致）。
import fs from 'node:fs'
import path from 'node:path'
import { ensureProxy, loadEnv, parseArgs, percentile, repoRoot, visionConfig } from './lib/boot.mjs'
import { REASONING_PRESETS, chatCompletion, extractJson, imagePart } from './lib/chat.mjs'
import { imagePathFor, readManifest } from './lib/manifest.mjs'
import { buildRequest, buildTask, loadVocab } from './lib/tasks.mjs'

ensureProxy()
loadEnv()

const args = parseArgs()
const base = visionConfig()
const models = String(args.models ?? base.model).split(',').map((s) => s.trim()).filter(Boolean)
const taskNames = args.task === 'both' ? ['inspect', 'extract'] : [String(args.task ?? 'inspect')]
const roles = args.roles ? new Set(String(args.roles).toUpperCase().split(',').map((s) => s.trim())) : null
const limit = args.limit ? +args.limit : Infinity
const repeats = +(args.repeats ?? 1)
const jsonMode = String(args['json-mode'] ?? 'object')
const reasoning = String(args.reasoning ?? 'none')
if (!(reasoning in REASONING_PRESETS)) throw new Error(`--reasoning 只能是 ${Object.keys(REASONING_PRESETS).join('、')}`)
const maxTokens = +(args['max-tokens'] ?? (reasoning === 'default' ? 4000 : 1500))
const concurrency = Math.max(1, +(args.concurrency ?? 3))
const tag = String(args.tag ?? 'eval')
const vocab = loadVocab(path.join(repoRoot, 'fixtures', 'vision', 'probe-vocab.json'))

const rows = readManifest()
const perRole = {}
const items = rows.filter((r) => {
  if (roles && !roles.has(r.role)) return false
  if (!fs.existsSync(imagePathFor(r))) return false
  perRole[r.role] = (perRole[r.role] ?? 0) + 1
  return perRole[r.role] <= limit
})
if (!items.length) throw new Error('没有可用的图片。先运行 node scripts/fetch-vision-set.mjs')

// 任务 × 模型 × 图 × 重复
const jobs = []
for (const model of models) for (const taskName of taskNames) for (const row of items) {
  // 抽取任务只在 A 组与 F 组有意义（有猫可看）；质检任务跑所有组
  if (taskName === 'extract' && !['A', 'F'].includes(row.role)) continue
  for (let rep = 0; rep < repeats; rep++) jobs.push({ model, taskName, row, rep })
}
console.log(`共 ${jobs.length} 次调用；模型 ${models.join('、')}；任务 ${taskNames.join('、')}；JSON 方式 ${jsonMode}；推理 ${reasoning}；并发 ${concurrency}`)

const tasks = Object.fromEntries(taskNames.map((n) => [n, buildTask(n, vocab)]))
const imageCache = new Map()
const partFor = (row) => {
  if (!imageCache.has(row.id)) imageCache.set(row.id, imagePart(fs.readFileSync(imagePathFor(row))))
  return imageCache.get(row.id)
}

const records = []
let done = 0
async function runJob(job) {
  const task = tasks[job.taskName]
  const cfg = { ...base, model: job.model }
  const req = buildRequest({ model: job.model, task, imagePartObj: partFor(job.row), jsonMode, maxTokens, extra: REASONING_PRESETS[reasoning] })
  const c = await chatCompletion(cfg, req, { timeoutMs: 60000 })
  const obj = c.ok ? extractJson(c.content) : null
  const chk = obj ? task.check(obj) : null
  const rec = {
    model: job.model, task: job.taskName, id: job.row.id, role: job.row.role, rep: job.rep,
    ok: c.ok, error: c.error, ms: c.ms, attempts: c.attempts,
    parsed: !!obj, valid: !!chk?.valid, outOfEnum: chk?.outOfEnum ?? [], missing: chk?.missing ?? [], extraKeys: chk?.extra ?? [],
    fenced: /^\s*```/.test(c.content),
    output: obj,
    usage: { prompt: c.usage?.prompt_tokens ?? null, completion: c.usage?.completion_tokens ?? null, reasoning: c.reasoningTokens ?? 0 },
  }
  if (obj && chk?.valid && task.decide) rec.decision = task.decide(obj)
  records.push(rec)
  if (++done % 20 === 0) console.log(`  进度 ${done}/${jobs.length}`)
}
{
  let i = 0
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (i < jobs.length) await runJob(jobs[i++])
  }))
}

// ---------------------------------------------------------------- 汇总
const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(0)}%` : '—')
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
const summary = { when: new Date().toISOString(), options: { models, tasks: taskNames, jsonMode, reasoning, maxTokens, repeats, limit: Number.isFinite(limit) ? limit : null, roles: roles ? [...roles] : null }, models: {} }

for (const model of models) {
  const ms = records.filter((r) => r.model === model)
  const lat = ms.filter((r) => r.ok).map((r) => r.ms)
  const s = {
    calls: ms.length,
    okRate: pct(ms.filter((r) => r.ok).length, ms.length),
    validRate: pct(ms.filter((r) => r.valid).length, ms.length),
    errors: Object.fromEntries([...ms.filter((r) => r.error).reduce((m, r) => m.set(r.error.slice(0, 60), (m.get(r.error.slice(0, 60)) ?? 0) + 1), new Map())]),
    fencedRate: pct(ms.filter((r) => r.fenced).length, ms.length),
    extraKeyRate: pct(ms.filter((r) => r.extraKeys.length).length, ms.length),
    latencyMs: { p50: percentile(lat, 50), p95: percentile(lat, 95), max: lat.length ? Math.max(...lat) : null },
    tokens: {
      promptMean: +(mean(ms.map((r) => r.usage.prompt).filter((x) => x != null)) ?? 0).toFixed(0),
      completionMean: +(mean(ms.map((r) => r.usage.completion).filter((x) => x != null)) ?? 0).toFixed(0),
      reasoningMean: +(mean(ms.map((r) => r.usage.reasoning)) ?? 0).toFixed(0),
    },
  }

  if (taskNames.includes('inspect')) {
    const ins = ms.filter((r) => r.task === 'inspect')
    const byRole = {}
    for (const role of [...new Set(ins.map((r) => r.role))].sort()) {
      const rr = ins.filter((r) => r.role === role)
      const valid = rr.filter((r) => r.decision)
      const reasons = {}
      for (const r of valid) for (const x of r.decision.reasons) reasons[x] = (reasons[x] ?? 0) + 1
      byRole[role] = {
        n: rr.length, invalid: rr.length - valid.length,
        acceptStrict: pct(valid.filter((r) => r.decision.accept).length, valid.length),
        acceptLenient: pct(valid.filter((r) => r.decision.acceptLenient).length, valid.length),
        rejectStrict: pct(valid.filter((r) => !r.decision.accept).length, valid.length),
        rejectLenient: pct(valid.filter((r) => !r.decision.acceptLenient).length, valid.length),
        reasons,
      }
    }
    s.inspect = byRole
    // 验收口径：A 组为正例（误拒），B 到 F 为反例（拒绝率）。「宽口径」不把非正脸算拒绝原因。
    const pos = ins.filter((r) => r.role === 'A' && r.decision)
    const neg = ins.filter((r) => ['B', 'C', 'D', 'E', 'F', 'G'].includes(r.role) && r.decision)
    s.inspectGate = {
      positiveFalseRejectStrict: pct(pos.filter((r) => !r.decision.accept).length, pos.length),
      positiveFalseRejectLenient: pct(pos.filter((r) => !r.decision.acceptLenient).length, pos.length),
      negativeRejectLenient: pct(neg.filter((r) => !r.decision.acceptLenient).length, neg.length),
      note: '验收线：反例拒绝率 ≥ 90%，正例误拒 ≤ 10%。G 组（侧脸、背影）待 Oxford 放行后补。',
    }
  }

  if (taskNames.includes('extract')) {
    const ex = ms.filter((r) => r.task === 'extract' && r.valid)
    const features = vocab.features.map((f) => f.key)
    const perFeature = {}
    for (const f of features) {
      // 一致率：同一张图重复多次，取值与众数相同的比例（按图平均）；只有 1 次重复时无意义
      const byImage = new Map()
      for (const r of ex.filter((x) => x.role === 'A')) {
        const arr = byImage.get(r.id) ?? []
        arr.push(r.output[f])
        byImage.set(r.id, arr)
      }
      const rates = []
      for (const arr of byImage.values()) {
        if (arr.length < 2) continue
        const counts = arr.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map())
        rates.push(Math.max(...counts.values()) / arr.length)
      }
      const dist = {}
      for (const r of ex.filter((x) => x.role === 'A')) dist[r.output[f]] = (dist[r.output[f]] ?? 0) + 1
      perFeature[f] = { selfConsistency: rates.length ? +mean(rates).toFixed(3) : null, nImagesWithRepeats: rates.length, distribution: dist }
    }
    s.extract = perFeature
    // 与带标签的图比对（清单 labels 里有值才算）
    const labelled = ex.filter((r) => rows.find((x) => x.id === r.id)?.labels)
    if (labelled.length) {
      const agree = {}
      for (const f of features) {
        const have = labelled.filter((r) => rows.find((x) => x.id === r.id).labels[f] != null)
        agree[f] = have.length ? `${pct(have.filter((r) => r.output[f] === rows.find((x) => x.id === r.id).labels[f]).length, have.length)}（n=${have.length}）` : '无标签'
      }
      s.extractAgreementWithLabels = agree
    } else s.extractAgreementWithLabels = '清单里还没有参照标签，只能报自一致率与分布'
  }
  summary.models[model] = s
}

// 模型之间在 A 组上的逐特征一致率（只有多个模型、且各有同一批图时才有意义）
if (taskNames.includes('extract') && models.length > 1) {
  const cross = {}
  const first = (m, id, f) => records.find((r) => r.model === m && r.task === 'extract' && r.id === id && r.rep === 0 && r.valid)?.output?.[f]
  for (const f of vocab.features.map((x) => x.key)) {
    let n = 0, same = 0
    for (const row of items.filter((r) => r.role === 'A')) {
      const a = first(models[0], row.id, f), b = first(models[1], row.id, f)
      if (a == null || b == null) continue
      n++; if (a === b) same++
    }
    cross[f] = `${pct(same, n)}（n=${n}）`
  }
  summary.crossModelAgreement = { models: models.slice(0, 2), perFeature: cross }
}

const outDir = path.join(repoRoot, '.cache', 'vision-eval', 'runs')
fs.mkdirSync(outDir, { recursive: true })
const file = path.join(outDir, `${tag}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
fs.writeFileSync(file, JSON.stringify({ summary, records }, null, 2))
console.log('\n' + JSON.stringify(summary, null, 2))
console.log(`\n已写入 ${path.relative(repoRoot, file)}`)
