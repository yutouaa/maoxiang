// 构建期字体子集：把完整 TTF 裁成只含项目用字的子集（TTF 给 satori，WOFF2 给网页）。
// 用法：node scripts/fonts/build.mjs        （总是重建）
//       node scripts/fonts/ensure.mjs       （输入没变就跳过）
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import subsetFont from 'subset-font'
import { FONT_JOBS, MANIFEST, PIPELINE_VERSION, ROOT, TTF_DIR, WEB_FACES } from './config.mjs'
import { collectCharsets, sortedText } from './charset.mjs'
import { readCmap } from './cmap.mjs'
import { buildWebFonts, faceFingerprintParts } from './web.mjs'

const require = createRequire(import.meta.url)
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')

function resolveSource(job) {
  // 源字体就在仓库里：版本用文件内容的哈希
  if (!job.pkg) return { version: sha256(fs.readFileSync(job.file)).slice(0, 16), file: job.file, license: job.licenseFile }
  let pkgJsonPath
  try {
    pkgJsonPath = require.resolve(`${job.pkg}/package.json`)
  } catch {
    throw new Error(`找不到字体源包 ${job.pkg}。请先运行 npm ci（它是 devDependencies）。`)
  }
  const pkgDir = path.dirname(pkgJsonPath)
  const version = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')).version
  return { pkgDir, version, file: path.join(pkgDir, job.file), license: path.resolve(pkgDir, job.licenseFile) }
}

/** 输入指纹：字符集、各网页字体面的配置与常用字集、源包版本、管线版本。ensure 用它判断要不要重建。web.mjs 的代码改了要改 PIPELINE_VERSION */
export function inputFingerprint(root = ROOT) {
  const cs = collectCharsets(root)
  const parts = [`pipeline:${PIPELINE_VERSION}`, `body:${sortedText(cs.body)}`, `title:${sortedText(cs.title)}`]
  for (const face of WEB_FACES) {
    let version = 'missing'
    try {
      version = resolveSource(face).version
    } catch {}
    parts.push(`${face.pkg ?? 'repo'}@${version}:${path.basename(face.file)}`, ...faceFingerprintParts(face, cs.title, root))
  }
  for (const job of FONT_JOBS) {
    let version = 'missing'
    try {
      version = resolveSource(job).version
    } catch {}
    parts.push(`${job.id}:${job.pkg}@${version}:${job.file}:${job.charset}:${job.target}`)
  }
  return crypto.createHash('sha256').update(parts.join('\n')).digest('hex')
}

export async function buildFonts({ root = ROOT, log = console.log } = {}) {
  const cs = collectCharsets(root)
  fs.mkdirSync(TTF_DIR, { recursive: true })
  const manifest = { pipelineVersion: PIPELINE_VERSION, inputFingerprint: inputFingerprint(root), builtAt: new Date().toISOString(), counts: { used: cs.used.size, body: cs.body.size, title: cs.title.size }, sourceFiles: cs.files, fonts: [] }

  for (const job of FONT_JOBS) {
    const src = resolveSource(job)
    const data = fs.readFileSync(src.file)
    const chars = job.charset === 'title' ? cs.title : cs.body
    // readCmap 只认裸 TTF/OTF；woff2 源（楷体）不读源字数，输出覆盖率照样按裁出来的 TTF 查
    const sourceCmap = job.file.endsWith('.woff2') ? null : readCmap(data)
    const text = sortedText(chars)
    const t0 = performance.now()
    const subset = await subsetFont(data, text, { targetFormat: job.target })
    const outCmap = readCmap(subset)
    fs.mkdirSync(path.dirname(job.out), { recursive: true })
    fs.writeFileSync(job.out, subset)
    const covered = [...chars].filter((c) => outCmap.has(c.codePointAt(0)))
    const missing = [...chars].filter((c) => !outCmap.has(c.codePointAt(0)))
    if (job.glyphList) fs.writeFileSync(job.glyphList, sortedText(new Set(covered)), 'utf8')
    manifest.fonts.push({
      id: job.id,
      family: job.family,
      source: { pkg: job.pkg, version: src.version, file: job.file, sha256: sha256(data), glyphsInSource: sourceCmap?.size ?? null },
      output: { file: path.relative(root, job.out).split(path.sep).join('/'), bytes: subset.length, sha256: sha256(subset) },
      requested: chars.size,
      covered: covered.length,
      missingFromSource: missing,
    })
    log(`[fonts] ${job.id.padEnd(9)} ${path.basename(job.out)}  ${(subset.length / 1024).toFixed(0)} KB  覆盖 ${covered.length}/${chars.size}  ${(performance.now() - t0).toFixed(0)} ms`)
  }
  manifest.web = await buildWebFonts({
    faces: WEB_FACES,
    loadSource: (face) => {
      const src = resolveSource(face)
      return { data: fs.readFileSync(src.file), license: src.license }
    },
    all: cs.title,
    root,
    log,
  })
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  return manifest
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  buildFonts().catch((e) => {
    console.error(`[fonts] 构建失败：${e.message}`)
    process.exit(1)
  })
}
