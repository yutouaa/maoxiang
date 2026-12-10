#!/usr/bin/env node
// 能力探测：对中转站上的每个看图模型，实测下面这些行为，结果落盘为 JSON，并打印一张汇总表。
//   1 列模型（/v1/models）   2 看图是否可用   3 推理 token 占用预算（小预算是否返回空内容）
//   4 关闭推理的请求体写法哪些有效   5 三种 JSON 方式（prompt / json_object / json_schema）对图像输入的表现
//   6 json_schema 是否真被执行（用「与提示相反」的枚举检验）   7 流式是否被缓冲   8 不存在的模型名怎么报错
//
// 用法：
//   node scripts/vision/probe-capabilities.mjs --models deepseek-flash,deepseek-flash-economy
//   node scripts/vision/probe-capabilities.mjs --models deepseek-flash --images 5 --repeats 3
//   选项：--images N（每种方式用几张图，默认 3） --repeats N（推理开关每种写法重复几次，默认 2） --out 目录
//
// 前置：仓库根有 .env.local（中转站配置）；图片来自 .cache/vision-set/images（先跑 fetch-vision-set.mjs，
// 没有图就用脚本内合成的小图，结论仅限「能不能看图」）。绝不输出 Key。
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { ensureProxy, loadEnv, parseArgs, percentile, repoRoot, visionConfig } from './lib/boot.mjs'
import { chatCompletion, chatStream, extractJson, imagePart, listModels } from './lib/chat.mjs'
import { buildRequest, buildTask, loadVocab } from './lib/tasks.mjs'
import { imagePathFor, readManifest } from './lib/manifest.mjs'

ensureProxy()
loadEnv()

const args = parseArgs()
const base = visionConfig()
const modelNames = String(args.models ?? base.model).split(',').map((s) => s.trim()).filter(Boolean)
const nImages = +(args.images ?? 3)
const repeats = +(args.repeats ?? 2)
const outDir = path.resolve(args.out ?? path.join(repoRoot, '.cache', 'vision-eval', 'capabilities'))
const vocab = loadVocab(path.join(repoRoot, 'fixtures', 'vision', 'probe-vocab.json'))
const task = buildTask('extract', vocab)

// 没有缓存图时的兜底：左红右蓝的 PNG（纯 Node 生成）。
function syntheticPng(w = 96, h = 64) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data])
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td))
    return Buffer.concat([len, td, c])
  }
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3
      if (x < w / 2) { raw[o] = 220; raw[o + 1] = 30; raw[o + 2] = 30 } else { raw[o] = 30; raw[o + 1] = 60; raw[o + 2] = 220 }
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

function pickImages() {
  const rows = fs.existsSync(path.join(repoRoot, 'fixtures', 'vision', 'manifest.jsonl')) ? readManifest() : []
  const have = rows.filter((r) => r.role === 'A' && fs.existsSync(imagePathFor(r))).slice(0, nImages)
  if (have.length) return { real: true, parts: have.map((r) => ({ id: r.id, part: imagePart(fs.readFileSync(imagePathFor(r))) })) }
  return { real: false, parts: [{ id: 'synthetic-red-blue', part: imagePart(syntheticPng(), 'image/png') }] }
}

const median = (a) => percentile(a, 50)

async function probeModel(model, images, listedIds) {
  const cfg = { ...base, model }
  const r = { model, listed: listedIds ? listedIds.includes(model) : null, startedAt: new Date().toISOString(), imagesReal: images.real, nImages: images.parts.length }
  const first = images.parts[0].part

  // 1 文本与看图基本可用
  const text = await chatCompletion(cfg, { model, max_tokens: 2000, messages: [{ role: 'user', content: '用一个词回答：天空通常是什么颜色？' }] })
  r.text = { ok: text.ok, ms: text.ms, reasoningTokens: text.reasoningTokens, error: text.error }
  // 2 小预算：推理 token 是否挤掉内容
  const small = await chatCompletion(cfg, buildRequest({ model, task, imagePartObj: first, jsonMode: 'prompt', maxTokens: 60 }))
  r.smallBudget60 = { ok: small.ok, error: small.error, finishReason: small.finishReason, reasoningTokens: small.reasoningTokens, completionTokens: small.usage?.completion_tokens ?? null, contentLen: small.content.length }

  // 3 关闭推理的写法
  const presets = {
    default: {},
    effort_none: { reasoning_effort: 'none' },
    effort_minimal: { reasoning_effort: 'minimal' },
    effort_low: { reasoning_effort: 'low' },
    thinking_disabled: { thinking: { type: 'disabled' } },
    template_thinking_off: { chat_template_kwargs: { thinking: false } },
    enable_thinking_false: { enable_thinking: false },
  }
  r.reasoningControls = {}
  for (const [name, extra] of Object.entries(presets)) {
    const runs = []
    for (let i = 0; i < repeats; i++) {
      const c = await chatCompletion(cfg, buildRequest({ model, task, imagePartObj: first, jsonMode: 'object', maxTokens: 4000, extra }))
      runs.push({ ok: c.ok, ms: c.ms, reasoning: c.reasoningTokens, completion: c.usage?.completion_tokens ?? null, error: c.error })
    }
    r.reasoningControls[name] = {
      okRate: runs.filter((x) => x.ok).length / runs.length,
      medianMs: median(runs.map((x) => x.ms)),
      medianReasoningTokens: median(runs.map((x) => x.reasoning)),
      errors: [...new Set(runs.map((x) => x.error).filter(Boolean))],
    }
  }
  // 选「推理 token 中位数为 0 且最快」的写法作为后续测试用；都没有则用 default
  const best = Object.entries(r.reasoningControls)
    .filter(([n, v]) => n !== 'default' && v.okRate === 1 && v.medianReasoningTokens === 0)
    .sort((a, b) => a[1].medianMs - b[1].medianMs)[0]
  r.reasoningOffPreset = best ? best[0] : null
  // 看图是否「真的」可用：请求成功不等于看见了图（有的模型在开着推理时会答「无法识别图片」，再按提示瞎填 JSON）。
  // 用左红右蓝的合成图验证，答案已知；分别在默认设置与关闭推理下各测一次。
  const rb = imagePart(syntheticPng(), 'image/png')
  const checkVision = async (extraBody) => {
    const v = await chatCompletion(cfg, {
      model, max_tokens: 4000, temperature: 0, ...extraBody,
      messages: [{ role: 'user', content: [rb, { type: 'text', text: '这张图的左半边和右半边分别是什么颜色？只输出 JSON：{"左":"…","右":"…"}' }] }],
    })
    const o = v.ok ? extractJson(v.content) : null
    return {
      requestOk: v.ok, correct: !!o && String(o['左']).includes('红') && String(o['右']).includes('蓝'),
      ms: v.ms, reasoningTokens: v.reasoningTokens, error: v.error, sample: (v.content ?? '').slice(0, 80),
    }
  }
  r.vision = { default: await checkVision({}), reasoningOff: best ? await checkVision(presets[best[0]]) : null }
  const seenOff = r.vision.reasoningOff?.correct === true
  const seenDefault = r.vision.default.correct === true
  r.visionVerdict = seenDefault && seenOff ? 'ok' : seenOff ? 'only_when_reasoning_off' : seenDefault ? 'only_by_default' : 'no'
  if (!seenOff && !seenDefault) {
    r.skipped = '看图验证未通过（左红右蓝），不再对图像输入做后续测试；这类模型对图像请求返回的 JSON 是编造的'
    r.finishedAt = new Date().toISOString()
    return r
  }

  const useOff = best && seenOff
  const extra = useOff ? presets[best[0]] : {}
  const maxTokens = useOff ? 1500 : 4000

  // 4 三种 JSON 方式 × 图像
  r.jsonModes = {}
  for (const mode of ['prompt', 'object', 'schema']) {
    const rows = []
    for (const img of images.parts) {
      const c = await chatCompletion(cfg, buildRequest({ model, task, imagePartObj: img.part, jsonMode: mode, maxTokens, extra }))
      const obj = c.ok ? extractJson(c.content) : null
      const chk = obj ? task.check(obj) : null
      rows.push({
        ok: c.ok, ms: c.ms, error: c.error,
        parsed: !!obj, fenced: /^\s*```/.test(c.content), strictParse: (() => { try { JSON.parse(c.content); return true } catch { return false } })(),
        valid: !!chk?.valid, outOfEnum: chk?.outOfEnum ?? [], extraKeys: chk?.extra ?? [], missing: chk?.missing ?? [],
        promptTokens: c.usage?.prompt_tokens ?? null, completionTokens: c.usage?.completion_tokens ?? null,
      })
    }
    const n = rows.length
    r.jsonModes[mode] = {
      n,
      requestOkRate: rows.filter((x) => x.ok).length / n,
      strictJsonRate: rows.filter((x) => x.strictParse).length / n,
      parsedRate: rows.filter((x) => x.parsed).length / n,
      validRate: rows.filter((x) => x.valid).length / n,
      fencedRate: rows.filter((x) => x.fenced).length / n,
      extraKeyRate: rows.filter((x) => x.extraKeys.length).length / n,
      medianMs: median(rows.map((x) => x.ms)),
      errors: [...new Set(rows.map((x) => x.error).filter(Boolean))],
      outOfEnum: rows.flatMap((x) => x.outOfEnum),
      extraKeys: [...new Set(rows.flatMap((x) => x.extraKeys))],
    }
  }

  // 5 schema 是否真被执行：枚举与提示里的说法相反（甲乙丙），只出现在 schema 里
  const probeEnum = ['甲', '乙', '丙']
  const schemaOnly = {
    type: 'object', additionalProperties: false, required: ['毛色'], properties: { 毛色: { type: 'string', enum: probeEnum } },
  }
  const so = await chatCompletion(cfg, {
    model, max_tokens: maxTokens, temperature: 0, ...extra,
    messages: [
      { role: 'system', content: '观察照片，用中文说出这只动物的毛色，输出 JSON，字段名「毛色」。' },
      { role: 'user', content: [first, { type: 'text', text: '请输出 JSON。' }] },
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'probe', strict: true, schema: schemaOnly } },
  })
  const soObj = so.ok ? extractJson(so.content) : null
  r.schemaEnforcement = {
    request: so.ok ? 'accepted' : so.error,
    outputValue: soObj?.毛色 ?? null,
    enforced: soObj ? probeEnum.includes(soObj.毛色) : null,
    note: '枚举只有「甲乙丙」；输出落在枚举内说明 schema 被执行（或被转写进了提示），输出自然语言说明被忽略。',
  }

  // 6 流式：要一段较长的输出，才看得出事件是均匀到达还是最后一把吐出来
  const st = await chatStream(cfg, {
    model, max_tokens: maxTokens, temperature: 0, ...extra,
    messages: [{ role: 'user', content: [first, { type: 'text', text: '用中文详细描述这张照片里的动物，写 150 字左右。' }] }],
  })
  const times = st.eventTimes ?? []
  const spread = times.length > 1 && st.ms ? (times[times.length - 1] - times[0]) / st.ms : null
  r.streaming = {
    status: st.status, totalMs: st.ms, firstChunkMs: st.firstChunkMs ?? null, firstTokenMs: st.firstTokenMs ?? null,
    chunkCount: st.chunkCount ?? null, eventCount: times.length, usageInStream: !!st.usage, textLen: (st.text ?? '').length,
    // 事件到达时间跨度占总时长的比例；跨度很小且事件不少，说明被中转站整段缓冲后一次吐出
    arrivalSpreadRatio: spread == null ? null : +spread.toFixed(2),
    buffered: st.status === 200 && spread != null ? (times.length > 8 && spread < 0.15) : null,
  }

  // 7 不存在的模型名
  const bad = await chatCompletion(cfg, { model: `${model}-does-not-exist`, max_tokens: 20, messages: [{ role: 'user', content: 'hi' }] }, { retries: 0 })
  r.unknownModel = { status: bad.status, error: bad.error }

  r.finishedAt = new Date().toISOString()
  return r
}

const lm = await listModels(base)
const listed = lm.json?.data?.map((m) => m.id) ?? null
console.log(`中转站模型列表：${listed ? listed.join('、') : `获取失败（HTTP ${lm.status}）`}`)
const images = pickImages()
console.log(`探测图片：${images.real ? `${images.parts.length} 张真猫图（来自测试集 A 组）` : '合成图（没有缓存的真图）'}`)

fs.mkdirSync(outDir, { recursive: true })
const all = []
for (const model of modelNames) {
  console.log(`\n== ${model} ==`)
  const res = await probeModel(model, images, listed)
  all.push(res)
  const file = path.join(outDir, `${model.replace(/[^\w.-]/g, '_')}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
  fs.writeFileSync(file, JSON.stringify(res, null, 2))
  console.log(`文本 ${res.text.ok ? '可用' : '失败：' + res.text.error}；看图结论：${res.visionVerdict}（默认设置 ${res.vision.default.correct ? '答对' : '没看见：' + (res.vision.default.error ?? res.vision.default.sample)}；关闭推理 ${res.vision.reasoningOff ? (res.vision.reasoningOff.correct ? '答对' : '没看见：' + (res.vision.reasoningOff.error ?? res.vision.reasoningOff.sample)) : '未测'}）`)
  if (res.skipped) { console.log(res.skipped); console.log(`已写入 ${path.relative(repoRoot, file)}`); continue }
  console.log(`预算 60 token：内容${res.smallBudget60.contentLen ? '有' : '为空'}（推理 ${res.smallBudget60.reasoningTokens}，finish=${res.smallBudget60.finishReason}）`)
  console.log('关闭推理写法（推理 token 中位数 / 中位耗时 ms / 成功率）：')
  for (const [n, v] of Object.entries(res.reasoningControls)) console.log(`  ${n.padEnd(22)} ${String(v.medianReasoningTokens).padStart(4)} / ${String(v.medianMs).padStart(5)} / ${v.okRate}`)
  console.log(`选用的关闭推理写法：${res.reasoningOffPreset ?? '无（保持默认并加大预算）'}`)
  console.log('JSON 方式（严格解析率 / 合法率 / 围栏率 / 多余键率 / 中位耗时）：')
  for (const [m, v] of Object.entries(res.jsonModes)) console.log(`  ${m.padEnd(7)} ${v.strictJsonRate} / ${v.validRate} / ${v.fencedRate} / ${v.extraKeyRate} / ${v.medianMs}ms ${v.errors.length ? '错误：' + v.errors.join('；') : ''}`)
  console.log(`json_schema 被执行：${res.schemaEnforcement.enforced}（请求${res.schemaEnforcement.request}，输出 ${JSON.stringify(res.schemaEnforcement.outputValue)}）`)
  console.log(`流式：首块 ${res.streaming.firstChunkMs}ms，首个内容 ${res.streaming.firstTokenMs}ms，共 ${res.streaming.totalMs}ms，${res.streaming.eventCount} 个事件，到达跨度占比 ${res.streaming.arrivalSpreadRatio}，缓冲=${res.streaming.buffered}，流内带用量=${res.streaming.usageInStream}`)
  console.log(`不存在的模型名：HTTP ${res.unknownModel.status} ${res.unknownModel.error ?? ''}`)
  console.log(`已写入 ${path.relative(repoRoot, file)}`)
}
