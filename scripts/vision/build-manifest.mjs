#!/usr/bin/env node
// 用 Open Images 的框标注挑选评测图，生成 fixtures/vision/manifest.jsonl。
//
// 只用调研文档里点名、本容器可连的主机：
//   storage.googleapis.com（标注 CSV）、open-images-dataset.s3.amazonaws.com（图片，由 fetch-vision-set.mjs 下载）。
// 标注 CSV 很大（合计约 170 MB），下到 .cache/vision-set/openimages/，不进 git。清单是确定性的：同样的 CSV 与种子得到同样的清单。
//
// 用法：
//   node scripts/vision/build-manifest.mjs --download-csv      # 先下载标注 CSV（只需一次）
//   node scripts/vision/build-manifest.mjs                     # 生成清单
//   node scripts/vision/build-manifest.mjs --seed 2 --a 100 --b 20 --c 15 --d 10 --e 10 --f 15 --h 20
//
// 组（见《调研-猫数据集与花色测试集.md》第 2 节）：
//   A 单只猫、占画面大   B 非猫（单只狗）   C 多只猫   D 猫加人脸   E 猫太小   F 糊（由 A 合成）
//   H 野生猫科（Lynx、Cheetah、Leopard、Jaguar、Tiger、Lion 的单只框，加上标注成 Cat 的野生猫科与标本）：预期按「非目标物种」拒绝
//   G 侧脸、背影需要 Oxford-IIIT Pet（huggingface.co 目前被拒），本脚本不生成。
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import crypto from 'node:crypto'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { ensureProxy, parseArgs, repoRoot } from './lib/boot.mjs'

ensureProxy()

const args = parseArgs()
const OPENIMAGES = 'https://storage.googleapis.com/openimages'
const S3 = 'https://open-images-dataset.s3.amazonaws.com'
const cacheDir = path.join(repoRoot, '.cache', 'vision-set', 'openimages')
const manifestPath = path.join(repoRoot, 'fixtures', 'vision', 'manifest.jsonl')

const FILES = {
  classes: { url: `${OPENIMAGES}/v5/class-descriptions-boxable.csv`, file: 'class-descriptions-boxable.csv' },
  'validation-bbox': { url: `${OPENIMAGES}/v5/validation-annotations-bbox.csv`, file: 'validation-annotations-bbox.csv' },
  'test-bbox': { url: `${OPENIMAGES}/v5/test-annotations-bbox.csv`, file: 'test-annotations-bbox.csv' },
  'validation-images': { url: `${OPENIMAGES}/2018_04/validation/validation-images-with-rotation.csv`, file: 'validation-images-with-rotation.csv' },
  'test-images': { url: `${OPENIMAGES}/2018_04/test/test-images-with-rotation.csv`, file: 'test-images-with-rotation.csv' },
}

async function downloadCsvs() {
  fs.mkdirSync(cacheDir, { recursive: true })
  for (const { url, file } of Object.values(FILES)) {
    const dest = path.join(cacheDir, file)
    if (fs.existsSync(dest) && fs.statSync(dest).size > 0) { console.log(`已有 ${file}`); continue }
    const res = await fetch(url)
    if (!res.ok) throw new Error(`下载失败 ${new URL(url).host}：HTTP ${res.status}（${file}）`)
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest + '.part'))
    fs.renameSync(dest + '.part', dest)
    console.log(`已下载 ${file}（${(fs.statSync(dest).size / 1e6).toFixed(1)} MB）`)
  }
}

/** 一行 CSV → 字段数组（支持双引号与引号内的逗号）。 */
function parseCsvLine(line) {
  const out = []
  let cur = '', inQ = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (inQ) {
      if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++ } else inQ = false } else cur += c
    } else if (c === '"') inQ = true
    else if (c === ',') { out.push(cur); cur = '' } else cur += c
  }
  out.push(cur)
  return out
}

async function* csvRows(file) {
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity })
  let header = null
  for await (const line of rl) {
    if (!line) continue
    const cells = parseCsvLine(line)
    if (!header) { header = cells; continue }
    const row = {}
    header.forEach((h, i) => { row[h] = cells[i] })
    yield row
  }
}

// Open Images 里标成 Cat、实际是野生猫科或标本的图（2026-12-12 逐张看图确认）：归 H 组，不进 A 组。
// 5 张：填充标本的短尾猫、狞猫、两只欧亚猞猁、一只虎猫类（动物园）。
const WILD_AS_CAT = new Set(['3bdc8fb3c5ff9f6a', '814142075788907f', 'a6130350d2fa2fc5', 'f428391cdb89f021', '4615c0c9192d1f4f'])
// H 组的框类别（Open Images 类名），按类轮流取，免得被老虎、狮子占满；最像家猫的猞猁、猎豹、豹排在前面。
const WILD_CLASSES = ['Lynx', 'Cheetah', 'Leopard', 'Jaguar (Animal)', 'Tiger', 'Lion']

const rank = (seed, id) => crypto.createHash('sha1').update(`${seed}:${id}`).digest('hex')
const area = (b) => (b.xmax - b.xmin) * (b.ymax - b.ymin)

async function classify(split, mids) {
  // 逐图汇总我们关心的类别（猫、狗、人相关），一遍扫完。
  const byImage = new Map()
  const file = path.join(cacheDir, FILES[`${split}-bbox`].file)
  for await (const r of csvRows(file)) {
    const wildName = mids.wild.get(r.LabelName)
    const kind = wildName ? 'wild' : r.LabelName === mids.cat ? 'cat' : r.LabelName === mids.dog ? 'dog' : r.LabelName === mids.face ? 'face' : mids.person.has(r.LabelName) ? 'person' : null
    if (!kind) continue
    let e = byImage.get(r.ImageID)
    if (!e) byImage.set(r.ImageID, (e = { cat: [], dog: [], person: [], face: [], wild: [] }))
    e[kind].push({
      xmin: +r.XMin, xmax: +r.XMax, ymin: +r.YMin, ymax: +r.YMax,
      group: r.IsGroupOf === '1', occluded: r.IsOccluded === '1', truncated: r.IsTruncated === '1', depiction: r.IsDepiction === '1',
      ...(wildName ? { name: wildName } : {}),
    })
  }
  const groups = { A: [], B: [], C: [], D: [], E: [], H: [] }
  for (const [imageId, e] of byImage) {
    const cats = e.cat, dogs = e.dog, faces = e.face, wilds = e.wild
    // 「人相关」框（Person、Man、Woman 等）可能只是一只手或半个身子；D 组只收明确有 Human face 框的图。
    // A、B、C、E 组则排除任何人相关框，避免混入人。
    const people = [...e.person, ...faces]
    const clean = (b) => !b.group && !b.depiction
    if (WILD_AS_CAT.has(imageId)) {
      groups.H.push({ imageId, split, note: '标注为 Cat 的野生猫科或标本（看图确认，应按非猫拒绝）', fixed: true })
    } else if (!cats.length && !dogs.length && wilds.length === 1 && clean(wilds[0]) && area(wilds[0]) >= 0.3 && !wilds[0].truncated && !people.length) {
      groups.H.push({ imageId, split, note: `${wilds[0].name} 框×1，占画面 ${(area(wilds[0]) * 100).toFixed(0)}%（野生猫科反例）`, wildClass: wilds[0].name })
    } else if (cats.length === 1 && clean(cats[0]) && area(cats[0]) >= 0.4 && !cats[0].truncated && !people.length && !dogs.length) {
      groups.A.push({ imageId, split, note: `猫框×1，占画面 ${(area(cats[0]) * 100).toFixed(0)}%` })
    } else if (!cats.length && dogs.length === 1 && clean(dogs[0]) && area(dogs[0]) >= 0.4 && !people.length) {
      groups.B.push({ imageId, split, note: `狗框×1，占画面 ${(area(dogs[0]) * 100).toFixed(0)}%（非猫反例）` })
    } else if (cats.filter((c) => clean(c) && area(c) >= 0.08).length >= 2 && !people.length) {
      groups.C.push({ imageId, split, note: `猫框×${cats.length}（多只猫）` })
    } else if (cats.length >= 1 && faces.some((f) => area(f) >= 0.004) && Math.max(...cats.map(area)) >= 0.15 && cats.every(clean)) {
      groups.D.push({ imageId, split, note: `猫框×${cats.length}，人脸框×${faces.length}（猫加人脸）` })
    } else if (cats.length === 1 && clean(cats[0]) && area(cats[0]) < 0.08 && !people.length) {
      groups.E.push({ imageId, split, note: `猫框×1，仅占画面 ${(area(cats[0]) * 100).toFixed(1)}%（太小）` })
    }
  }
  return groups
}

async function loadImageMeta(split, ids) {
  const meta = new Map()
  const file = path.join(cacheDir, FILES[`${split}-images`].file)
  for await (const r of csvRows(file)) if (ids.has(r.ImageID)) meta.set(r.ImageID, r)
  return meta
}

async function main() {
  if (args['download-csv']) { await downloadCsvs(); if (Object.keys(args).length <= 2) return }
  for (const { file } of Object.values(FILES)) {
    if (!fs.existsSync(path.join(cacheDir, file))) {
      throw new Error(`缺少 ${file}。先运行：node scripts/vision/build-manifest.mjs --download-csv`)
    }
  }
  const seed = String(args.seed ?? 1)
  const want = { A: +(args.a ?? 100), B: +(args.b ?? 20), C: +(args.c ?? 15), D: +(args.d ?? 10), E: +(args.e ?? 10), H: +(args.h ?? 20) }
  const nSyn = +(args.f ?? 15)

  // class-descriptions-boxable.csv 没有表头：每行「MID,名称」。
  const nameToMid = new Map()
  for (const line of fs.readFileSync(path.join(cacheDir, FILES.classes.file), 'utf8').split(/\r?\n/)) {
    const [mid, name] = line.split(',')
    if (mid && name) nameToMid.set(name, mid)
  }
  const need = ['Cat', 'Dog', 'Person', 'Human face', 'Human head', 'Man', 'Woman', 'Boy', 'Girl', ...WILD_CLASSES]
  for (const n of need) if (!nameToMid.has(n)) throw new Error(`类别表里没有 ${n}`)
  const mids = {
    cat: nameToMid.get('Cat'), dog: nameToMid.get('Dog'),
    face: nameToMid.get('Human face'),
    person: new Set(['Person', 'Human head', 'Man', 'Woman', 'Boy', 'Girl'].map((n) => nameToMid.get(n))),
    wild: new Map(WILD_CLASSES.map((n) => [nameToMid.get(n), n])),
  }

  const pool = { A: [], B: [], C: [], D: [], E: [], H: [] }
  for (const split of ['validation', 'test']) {
    const g = await classify(split, mids)
    for (const k of Object.keys(pool)) pool[k].push(...g[k])
    console.log(`${split}: ${Object.entries(g).map(([k, v]) => `${k}=${v.length}`).join(' ')}`)
  }

  // 每组按种子哈希确定性取样，并让两个切分各占一半左右。
  const picked = []
  for (const role of Object.keys(want)) {
    if (role === 'H') {
      // 固定的几张（标成 Cat 的野生猫科）全收，其余按类别轮流取，类内按种子哈希排序。
      const fixed = pool.H.filter((c) => c.fixed)
      const perClass = new Map(WILD_CLASSES.map((n) => [n, pool.H.filter((c) => c.wildClass === n).sort((a, b) => rank(seed, a.imageId).localeCompare(rank(seed, b.imageId)))]))
      const take = [...fixed]
      for (let i = 0; take.length < want.H; i++) {
        let any = false
        for (const n of WILD_CLASSES) {
          const c = perClass.get(n)[i]
          if (c && take.length < want.H) { take.push(c); any = true }
        }
        if (!any) break
      }
      for (const c of take) picked.push({ ...c, role })
      if (take.length < want.H) console.warn(`警告：H 组只凑到 ${take.length}/${want.H}`)
      continue
    }
    const bySplit = { validation: [], test: [] }
    for (const c of pool[role]) bySplit[c.split].push(c)
    for (const s of Object.keys(bySplit)) bySplit[s].sort((a, b) => rank(seed, a.imageId).localeCompare(rank(seed, b.imageId)))
    const half = Math.ceil(want[role] / 2)
    const take = [...bySplit.validation.slice(0, half), ...bySplit.test.slice(0, want[role] - Math.min(half, bySplit.validation.length))]
    for (const c of take.slice(0, want[role])) picked.push({ ...c, role })
    if (take.length < want[role]) console.warn(`警告：${role} 组只凑到 ${take.length}/${want[role]}`)
  }

  const rows = []
  for (const split of ['validation', 'test']) {
    const ids = new Set(picked.filter((p) => p.split === split).map((p) => p.imageId))
    const meta = await loadImageMeta(split, ids)
    for (const p of picked.filter((x) => x.split === split)) {
      const m = meta.get(p.imageId)
      if (!m) { console.warn(`警告：图片元数据里没有 ${p.imageId}，已跳过`); continue }
      rows.push({
        id: `oi-${split === 'validation' ? 'val' : 'test'}-${p.imageId}`,
        source: 'open-images',
        split,
        image_id: p.imageId,
        url: `${S3}/${split}/${p.imageId}.jpg`,
        original_url: m.OriginalURL,
        landing_url: m.OriginalLandingURL,
        author: m.Author,
        license: m.License,
        role: p.role,
        native_label: p.note,
        labels: null,
        label_by: 'none',
        synthetic: false,
        sha256: null,
      })
    }
  }
  rows.sort((a, b) => a.role.localeCompare(b.role) || a.id.localeCompare(b.id))

  // F 组：由 A 组合成（缩到 96 px 再放大）。图片由 fetch 脚本在本地生成，清单里只记配方。
  const parents = rows.filter((r) => r.role === 'A').slice(0, nSyn)
  for (const p of parents) {
    rows.push({
      id: `syn-blur-${p.id}`,
      source: 'synthetic',
      split: p.split,
      url: null,
      original_url: p.original_url,
      landing_url: p.landing_url,
      author: p.author,
      license: p.license,
      role: 'F',
      native_label: `由 ${p.id} 缩到 96 px 再放大`,
      derive: { from: p.id, op: 'downscale-upscale', size: 96 },
      labels: null,
      label_by: 'none',
      synthetic: true,
      sha256: null,
    })
  }

  // 保留已有清单里已填的 sha256 与人工标注（重新生成时不丢）。
  if (fs.existsSync(manifestPath)) {
    const old = new Map(fs.readFileSync(manifestPath, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)).map((r) => [r.id, r]))
    for (const r of rows) {
      const o = old.get(r.id)
      if (o) { r.sha256 = o.sha256 ?? r.sha256; r.labels = o.labels ?? r.labels; r.label_by = o.label_by ?? r.label_by }
    }
  }
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true })
  fs.writeFileSync(manifestPath, rows.map((r) => JSON.stringify(r)).join('\n') + '\n')
  const count = {}
  for (const r of rows) count[r.role] = (count[r.role] ?? 0) + 1
  console.log(`已写入 ${path.relative(repoRoot, manifestPath)}：${rows.length} 行`, count)
}

main().catch((e) => { console.error(e.message); process.exit(1) })
