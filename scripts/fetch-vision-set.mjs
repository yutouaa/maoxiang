#!/usr/bin/env node
// 按 fixtures/vision/manifest.jsonl 下载评测图到 .cache/vision-set/images/（不进 git）。
//
// 特性：只用 Node 内置模块；断点续传（已存在且校验通过的跳过）；sha256 校验；限速与并发上限；
// 被拒的主机只报主机名，不换主机、不绕路。
//
// 用法：
//   node scripts/fetch-vision-set.mjs                    # 下载清单里的全部图
//   node scripts/fetch-vision-set.mjs --roles A,B        # 只要某几组
//   node scripts/fetch-vision-set.mjs --limit 5          # 每组最多 5 张（冒烟用）
//   node scripts/fetch-vision-set.mjs --lock             # 把首次下载得到的 sha256 写回清单（信任首次下载）
//   node scripts/fetch-vision-set.mjs --concurrency 3 --delay 150
//
// F 组（糊）由 A 组在本地合成，需要 sharp；没装 sharp 时跳过并提示。
import fs from 'node:fs'
import crypto from 'node:crypto'
import { ensureProxy, parseArgs } from './vision/lib/boot.mjs'
import { readManifest, writeManifest, imagePathFor, imageDir } from './vision/lib/manifest.mjs'

ensureProxy()

const args = parseArgs()
const concurrency = Math.max(1, +(args.concurrency ?? 3))
const delayMs = +(args.delay ?? 150)
const roles = args.roles ? new Set(String(args.roles).split(',').map((s) => s.trim().toUpperCase())) : null
const limit = args.limit ? +args.limit : Infinity
const lock = !!args.lock

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const rows = readManifest()
const perRole = {}
const todo = rows.filter((r) => {
  if (roles && !roles.has(r.role)) return false
  perRole[r.role] = (perRole[r.role] ?? 0) + 1
  return perRole[r.role] <= limit
})

fs.mkdirSync(imageDir, { recursive: true })
const stats = { ok: 0, skipped: 0, failed: 0, synthetic: 0, syntheticSkipped: 0 }
const deniedHosts = new Map()
const lockUpdates = new Map()

async function fetchOne(row) {
  const dest = imagePathFor(row)
  if (fs.existsSync(dest)) {
    const have = sha256(fs.readFileSync(dest))
    if (!row.sha256 || row.sha256 === have) {
      if (!row.sha256) lockUpdates.set(row.id, have)
      stats.skipped++
      return
    }
    console.warn(`校验不符，重新下载：${row.id}`)
  }
  const host = new URL(row.url).host
  let res
  try {
    res = await fetch(row.url)
  } catch (e) {
    deniedHosts.set(host, `无法连接（${e.cause?.code ?? e.cause?.message ?? e.message}）`)
    stats.failed++
    return
  }
  if (!res.ok) {
    deniedHosts.set(host, `HTTP ${res.status}`)
    stats.failed++
    return
  }
  const buf = Buffer.from(await res.arrayBuffer())
  const got = sha256(buf)
  if (row.sha256 && row.sha256 !== got) {
    console.warn(`sha256 与清单不符，未保存：${row.id}`)
    stats.failed++
    return
  }
  fs.writeFileSync(dest + '.part', buf)
  fs.renameSync(dest + '.part', dest)
  lockUpdates.set(row.id, got)
  stats.ok++
  await sleep(delayMs)
}

async function synthesize(row) {
  const parent = rows.find((r) => r.id === row.derive.from)
  const src = parent && imagePathFor(parent)
  if (!src || !fs.existsSync(src)) { stats.syntheticSkipped++; return }
  const dest = imagePathFor(row)
  if (fs.existsSync(dest)) { lockUpdates.set(row.id, sha256(fs.readFileSync(dest))); stats.skipped++; return }
  let sharp
  try { sharp = (await import('sharp')).default } catch {
    stats.syntheticSkipped++
    if (!synthesize.warned) { console.warn('没有安装 sharp，F 组（合成糊图）已跳过。'); synthesize.warned = true }
    return
  }
  const meta = await sharp(src).metadata()
  const small = await sharp(src).resize({ width: row.derive.size, height: row.derive.size, fit: 'inside' }).jpeg({ quality: 85 }).toBuffer()
  const out = await sharp(small).resize({ width: meta.width, height: meta.height, fit: 'fill', kernel: 'linear' }).jpeg({ quality: 90 }).toBuffer()
  fs.writeFileSync(dest, out)
  lockUpdates.set(row.id, sha256(out))
  stats.synthetic++
}

async function runPool(items, fn) {
  let i = 0
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (i < items.length) { const row = items[i++]; await fn(row) }
  }))
}

await runPool(todo.filter((r) => r.url), fetchOne)
for (const row of todo.filter((r) => r.derive)) await synthesize(row)

if (lock) {
  let changed = 0
  const updated = rows.map((r) => {
    const h = lockUpdates.get(r.id)
    // 合成图的字节取决于 sharp/libvips 版本，不锁校验和（只锁真图）。
    if (h && !r.sha256 && !r.synthetic) { changed++; return { ...r, sha256: h } }
    return r
  })
  writeManifest(updated)
  console.log(`已把 ${changed} 个 sha256 写回清单。`)
}

console.log(`完成：新下载 ${stats.ok}，已有 ${stats.skipped}，失败 ${stats.failed}，合成 ${stats.synthetic}，合成跳过 ${stats.syntheticSkipped}`)
if (deniedHosts.size) {
  console.error('下列主机连不上，请联系用户放行（不要换主机）：')
  for (const [h, why] of deniedHosts) console.error(`  ${h} — ${why}`)
  process.exitCode = 2
}
