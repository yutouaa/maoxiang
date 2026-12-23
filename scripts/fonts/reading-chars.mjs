// 从评测录制（tests/reading/eval/recordings，真实模型写的解读）里收常见字，写进 reading-chars.txt，楷体的 reading 片照它收字。
// 重录评测之后跑一次：node scripts/fonts/reading-chars.mjs。只出现在一份录制里的字不收，那多半是偶然用到的，由 rest 片兜底。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ROOT } from './config.mjs'
import { READING_CHARS_FILE } from './page-chars.mjs'
import { readJson, walkFiles } from './sources.mjs'

const HAN = /[\u3400-\u9fff]/

export function commonReadingChars(root = ROOT) {
  const seen = new Map()
  for (const p of walkFiles(path.join(root, 'tests', 'reading', 'eval', 'recordings'), (n) => n.endsWith('.json'))) {
    for (const ch of new Set(readJson(p).text ?? '')) if (HAN.test(ch)) seen.set(ch, (seen.get(ch) ?? 0) + 1)
  }
  return [...seen].filter(([, n]) => n > 1).map(([ch]) => ch).sort((a, b) => a.codePointAt(0) - b.codePointAt(0))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const chars = commonReadingChars()
  fs.writeFileSync(path.join(ROOT, READING_CHARS_FILE), `${chars.join('').replace(/.{50}/gu, '$&\n').trimEnd()}\n`, 'utf8')
  console.log(`[fonts] ${READING_CHARS_FILE}：${chars.length} 字`)
}
