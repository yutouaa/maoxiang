// OpenAI 兼容 chat/completions 的最小调用器，评测脚本专用。
//
// 注意：这是 T4-1 在 T1-3 的 VisionAdapter 落地之前使用的临时替身。形状刻意与适配器一致
//（baseUrl 不带 /v1、由这里拼接；超时；重试一次；记录用量与推理 token；内容为空按失败处理），
// T1-3 合并后，评测脚本改为经适配器调用，本文件随之删除。
// 绝不把 Key 写进日志、错误信息或结果文件。

export function normalizeBase(url) {
  return String(url).trim().replace(/\/+$/, '').replace(/\/v1$/, '')
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** 把 Key 从任意文本里抹掉。 */
function scrub(text, cfg) {
  let s = String(text ?? '')
  if (cfg?.apiKey) s = s.split(cfg.apiKey).join('***')
  return s
}

async function once(cfg, method, pathName, body, { stream, timeoutMs }) {
  const t0 = Date.now()
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetch(`${normalizeBase(cfg.baseUrl)}/v1/${pathName}`, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
    })
    if (!stream) {
      const text = await res.text()
      let json = null
      try { json = JSON.parse(text) } catch { /* 非 JSON 响应 */ }
      return { status: res.status, ms: Date.now() - t0, json, rawHead: json ? undefined : scrub(text.slice(0, 200), cfg) }
    }
    const reader = res.body.getReader()
    const dec = new TextDecoder()
    const events = []
    let buf = ''
    let firstChunkMs = null
    let firstTokenMs = null
    let chunkCount = 0
    let errorText = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (firstChunkMs === null) firstChunkMs = Date.now() - t0
      chunkCount++
      buf += dec.decode(value, { stream: true })
      let idx
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim()
        buf = buf.slice(idx + 1)
        if (!line.startsWith('data:')) { if (res.status >= 400 && line) errorText += line; continue }
        const payload = line.slice(5).trim()
        if (payload === '[DONE]') continue
        try {
          const ev = JSON.parse(payload)
          if (firstTokenMs === null && ev.choices?.[0]?.delta?.content) firstTokenMs = Date.now() - t0
          events.push({ t: Date.now() - t0, ev })
        } catch { /* 忽略半行 */ }
      }
    }
    if (res.status >= 400) errorText += buf
    const text = events.map((e) => e.ev.choices?.[0]?.delta?.content ?? '').join('')
    const usage = [...events].reverse().map((e) => e.ev.usage).find(Boolean) ?? null
    return {
      status: res.status, ms: Date.now() - t0, firstChunkMs, firstTokenMs, chunkCount,
      eventTimes: events.map((e) => e.t), text, usage, rawHead: errorText ? scrub(errorText.slice(0, 200), cfg) : undefined,
    }
  } finally {
    clearTimeout(timer)
  }
}

/** 带一次重试（网络错误、超时、429、5xx）。 */
async function withRetry(cfg, method, pathName, body, opts) {
  const { retries = 1, timeoutMs = 60000, stream = false } = opts
  let last
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      last = await once(cfg, method, pathName, body, { stream, timeoutMs })
      last.attempts = attempt + 1
      if (last.status < 500 && last.status !== 429) return last
    } catch (e) {
      last = { status: 0, ms: timeoutMs, error: e.name === 'AbortError' ? 'timeout' : scrub(e.message, cfg), attempts: attempt + 1 }
    }
    if (attempt < retries) await sleep(800)
  }
  return last
}

export function listModels(cfg, opts = {}) {
  return withRetry(cfg, 'GET', 'models', null, opts)
}

/**
 * 调一次 chat/completions，返回统一结构：
 * { ok, status, ms, content, reasoningContent, finishReason, usage, reasoningTokens, error, attempts }
 * 内容为空视为失败（ok=false，error='empty_content'），并保留推理 token 数供排查。
 */
export async function chatCompletion(cfg, body, opts = {}) {
  const r = await withRetry(cfg, 'POST', 'chat/completions', body, opts)
  const choice = r.json?.choices?.[0]
  const content = choice?.message?.content ?? ''
  const usage = r.json?.usage ?? null
  const out = {
    status: r.status, ms: r.ms, attempts: r.attempts,
    content,
    reasoningChars: (choice?.message?.reasoning_content ?? '').length,
    finishReason: choice?.finish_reason ?? null,
    usage,
    reasoningTokens: usage?.completion_tokens_details?.reasoning_tokens ?? 0,
    error: null,
  }
  if (r.error) out.error = r.error
  else if (r.status >= 400 || r.json?.error) {
    out.error = `http_${r.status}:${scrub(r.json?.error?.message ?? r.json?.error ?? r.rawHead ?? '', cfg)}`.slice(0, 220)
  } else if (!content.trim()) out.error = 'empty_content'
  out.ok = !out.error
  return out
}

export async function chatStream(cfg, body, opts = {}) {
  const r = await withRetry(cfg, 'POST', 'chat/completions', { ...body, stream: true, stream_options: { include_usage: true } }, { ...opts, stream: true })
  return r
}

/** 图片 content part；mime 默认 jpeg。 */
export function imagePart(buffer, mime = 'image/jpeg') {
  return { type: 'image_url', image_url: { url: `data:${mime};base64,${Buffer.from(buffer).toString('base64')}` } }
}

/** 从模型文本里取 JSON：去掉 ```json 围栏，必要时截取第一个平衡的 {...}。失败返回 null。 */
export function extractJson(text) {
  if (!text) return null
  let s = String(text).trim()
  const fence = s.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  if (fence) s = fence[1].trim()
  try { return JSON.parse(s) } catch { /* 继续 */ }
  const start = s.indexOf('{')
  if (start < 0) return null
  let depth = 0, inStr = false, esc = false
  for (let i = start; i < s.length; i++) {
    const c = s[i]
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue }
    if (c === '"') inStr = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) { try { return JSON.parse(s.slice(start, i + 1)) } catch { return null } }
  }
  return null
}

/** 调用方选择的「关闭推理」请求体字段；不同中转站写法不同，由探测脚本验证后定。 */
export const REASONING_PRESETS = {
  default: {},
  none: { reasoning_effort: 'none' },
  disabled: { thinking: { type: 'disabled' } },
  low: { reasoning_effort: 'low' },
}
