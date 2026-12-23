// 输入没变就跳过构建；变了或输出缺失就重建，然后做覆盖率检查。
// predev / prebuild / pretest 都挂这个，所以日常不用手动跑 fonts:build。
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { FONT_JOBS, MANIFEST, ROOT, WEB_DIR, WEB_FACES } from './config.mjs'
import { buildFonts, inputFingerprint } from './build.mjs'
import { checkCoverage } from './check.mjs'

export function isUpToDate(root = ROOT) {
  if (!fs.existsSync(MANIFEST)) return false
  if (!FONT_JOBS.every((j) => fs.existsSync(j.out) && (!j.glyphList || fs.existsSync(j.glyphList)))) return false
  try {
    const m = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'))
    const webFiles = [...WEB_FACES.map((f) => f.css), ...WEB_FACES.map((f) => f.license), ...(m.web ?? []).map((f) => path.join(WEB_DIR, f.file))]
    if (!m.web || !webFiles.every((f) => fs.existsSync(f))) return false
    return m.inputFingerprint === inputFingerprint(root)
  } catch {
    return false
  }
}

export async function ensureFonts({ root = ROOT, log = console.log } = {}) {
  if (isUpToDate(root)) {
    log('[fonts] 字体子集是最新的，跳过构建。')
  } else {
    log('[fonts] 字体子集缺失或已过期，开始构建（首次约十几秒）……')
    await buildFonts({ root, log })
  }
  const r = checkCoverage(root)
  if (r.missing.length) {
    const lines = Object.entries(r.bySource).map(([f, c]) => `  - ${f}：${c}`)
    throw new Error(`字体缺字（${r.missing.length}）：${r.missing.map((m) => m.char).join('')}\n${lines.join('\n')}`)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  ensureFonts().catch((e) => {
    console.error(`[fonts] ${e.message}`)
    process.exit(1)
  })
}
