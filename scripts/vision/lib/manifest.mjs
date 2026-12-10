// 测试集清单的读写与图片缓存路径。
import fs from 'node:fs'
import path from 'node:path'
import { repoRoot } from './boot.mjs'

export const manifestPath = path.join(repoRoot, 'fixtures', 'vision', 'manifest.jsonl')
export const imageDir = path.join(repoRoot, '.cache', 'vision-set', 'images')

export function readManifest(file = manifestPath) {
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l))
}

export function writeManifest(rows, file = manifestPath) {
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n')
}

export function imagePathFor(row) {
  return path.join(imageDir, `${row.id}.jpg`)
}
