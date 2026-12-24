// 主流程冒烟：建结果 → 生成解读（事件流）→ 读回记录 → 取分享卡与预览图 → 缓存命中 → 删除后 404。
// 全程不带照片，生日是固定的测试值，不打印也不落盘。模型走服务端当前模式（冒烟时固定为 mock）。
const SPECIES = 'cat'

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function pngSize(bytes) {
  const b = Buffer.from(bytes)
  if (b.length < 24 || !PNG_MAGIC.every((v, i) => b[i] === v)) return null
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
}

/** 逐步执行，返回 [{ name, problems, ms }]。某一步失败后，依赖它的后续步骤会被跳过。 */
export async function runFlow(base) {
  const results = []
  const state = {}
  const step = async (name, fn) => {
    const t0 = Date.now()
    let problems = []
    try {
      problems = (await fn()) ?? []
    } catch (e) {
      problems = [e instanceof Error ? e.message : String(e)]
    }
    results.push({ name, problems, ms: Date.now() - t0 })
    return problems.length === 0
  }
  const post = (path, body, headers = {}) =>
    fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(120_000) })

  const created = await step('建结果并排盘', async () => {
    const r = await post(`/api/${SPECIES}/readings`, {
      schemaVersion: 1,
      species: SPECIES,
      name: '冒烟',
      sex: 'female',
      birth: { mode: 'exact', year: 2022, month: 3, day: 18 },
    })
    if (r.status !== 200) return [`状态码 ${r.status}`]
    const j = await r.json()
    if (typeof j.id !== 'string' || typeof j.deleteToken !== 'string') return ['响应里没有 id 或 deleteToken']
    state.id = j.id
    state.token = j.deleteToken
    return []
  })

  if (created) {
    await step('生成解读（事件流）', async () => {
      const r = await post(`/api/${SPECIES}/readings/${state.id}/reading`, undefined, { 'x-delete-token': state.token })
      if (r.status !== 200) return [`状态码 ${r.status}`]
      if (!(r.headers.get('content-type') ?? '').includes('x-ndjson')) return [`Content-Type 是 ${r.headers.get('content-type')}`]
      const types = (await r.text()).split('\n').filter(Boolean).map((l) => JSON.parse(l).type)
      const problems = []
      for (const need of ['lore', 'reading', 'done']) if (!types.includes(need)) problems.push(`事件流里没有 ${need}`)
      if (types.at(-1) !== 'done') problems.push(`最后一个事件是 ${types.at(-1)}，期望 done`)
      return problems
    })

    await step('读回记录（状态 ready，不含生日）', async () => {
      const r = await fetch(`${base}/api/${SPECIES}/readings/${state.id}`, { signal: AbortSignal.timeout(30_000) })
      if (r.status !== 200) return [`状态码 ${r.status}`]
      const text = await r.text()
      const j = JSON.parse(text)
      const problems = []
      if (j.status !== 'ready') problems.push(`status 是 ${j.status}，期望 ready`)
      if (j.input?.birth !== undefined || /"birth"\s*:/.test(text)) problems.push('记录里带了生日')
      return problems
    })

    // 体积上限与 tests/card/samples.ts 的 MAX_BYTES 相同
    for (const [label, suffix, w, h, maxKB] of [
      ['分享卡 1080×1440', '.png', 1080, 1440, 1700],
      ['预览图 1200×630', '.og.png', 1200, 630, 900],
    ]) {
      await step(label, async () => {
        const r = await fetch(`${base}/api/${SPECIES}/card/${state.id}${suffix}`, { signal: AbortSignal.timeout(60_000) })
        if (r.status !== 200) return [`状态码 ${r.status}`]
        if (r.headers.get('content-type') !== 'image/png') return [`Content-Type 是 ${r.headers.get('content-type')}`]
        const buf = new Uint8Array(await r.arrayBuffer())
        const size = pngSize(buf)
        const problems = []
        if (!size) problems.push('不是 PNG')
        else if (size.width !== w || size.height !== h) problems.push(`尺寸 ${size.width}×${size.height}，期望 ${w}×${h}`)
        if (buf.length > maxKB * 1024) problems.push(`体积 ${(buf.length / 1024).toFixed(0)} KB，超过 ${maxKB} KB`)
        const etag = r.headers.get('etag')
        if (!etag) return [...problems, '没有 ETag']
        const again = await fetch(`${base}/api/${SPECIES}/card/${state.id}${suffix}`, { headers: { 'if-none-match': etag }, signal: AbortSignal.timeout(30_000) })
        if (again.status !== 304) problems.push(`带 If-None-Match 再请求应回 304，实际 ${again.status}`)
        return problems
      })
    }

    await step('删除后记录与分享卡都是 404', async () => {
      const d = await fetch(`${base}/api/${SPECIES}/readings/${state.id}`, { method: 'DELETE', headers: { 'x-delete-token': state.token }, signal: AbortSignal.timeout(30_000) })
      if (d.status !== 204) return [`删除返回 ${d.status}，期望 204`]
      const problems = []
      for (const p of [`/api/${SPECIES}/readings/${state.id}`, `/api/${SPECIES}/card/${state.id}.png`]) {
        const r = await fetch(base + p, { signal: AbortSignal.timeout(30_000) })
        if (r.status !== 404) problems.push(`${p} 返回 ${r.status}，期望 404`)
      }
      return problems
    })
  }
  return results
}
