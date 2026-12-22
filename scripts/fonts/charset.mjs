// 用字收集：古籍引文、界面文案、短语库、示例数据，再加上 GB2312 常用字。
// 收集规则宁多勿少：任何 species/*/ 下相关 JSON 里的字符串值都算「会被显示」。
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, isIgnorableChar } from './config.mjs'

// 这些文件和目录里的字符串都会被收集（相对仓库根）。提示词、校验词表不显示，不收。
const SPECIES_DATA_FILES = ['copy.json', 'card.json', 'pack.json', 'features.json', 'quiz.json']
const SPECIES_DATA_DIRS = ['lore', 'rules']
const SKIP_FILES = new Set(['schema.json'])

const BASIC_PUNCT = '，。、；：？！“”‘’（）《》〈〉·—…〔〕「」『』〇×％℃°'

function walk(dir, out) {
  if (!fs.existsSync(dir)) return
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name)
    if (ent.isDirectory()) walk(p, out)
    else if (ent.name.endsWith('.json') && !SKIP_FILES.has(ent.name)) out.push(p)
  }
}

function collectStrings(value, out) {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) for (const v of value) collectStrings(v, out)
  else if (value && typeof value === 'object') for (const v of Object.values(value)) collectStrings(v, out)
}

export function listSourceFiles(root = ROOT) {
  const files = []
  const speciesDir = path.join(root, 'species')
  if (fs.existsSync(speciesDir)) {
    for (const sp of fs.readdirSync(speciesDir, { withFileTypes: true })) {
      if (!sp.isDirectory()) continue
      for (const f of SPECIES_DATA_FILES) {
        const p = path.join(speciesDir, sp.name, f)
        if (fs.existsSync(p)) files.push(p)
      }
      for (const d of SPECIES_DATA_DIRS) walk(path.join(speciesDir, sp.name, d), files)
    }
  }
  walk(path.join(root, 'fixtures'), files)
  return files.sort()
}

// GB2312：一级 3755 字（B0A1-D7F9），二级 3008 字（D8A1-F7FE）
function gb2312(level) {
  const dec = new TextDecoder('gb2312')
  const out = new Set()
  const [hiFrom, hiTo] = level === 1 ? [0xb0, 0xd7] : [0xd8, 0xf7]
  for (let hi = hiFrom; hi <= hiTo; hi++) {
    for (let lo = 0xa1; lo <= 0xfe; lo++) {
      if (level === 1 && hi === 0xd7 && lo > 0xf9) continue // D7FA-D7FE 无字
      const s = dec.decode(new Uint8Array([hi, lo]))
      if (s && s !== '�') out.add(s)
    }
  }
  return out
}

/** @returns {{ used: Set<string>, usedBySource: Map<string, Set<string>>, body: Set<string>, title: Set<string>, files: string[] }} */
export function collectCharsets(root = ROOT) {
  const files = listSourceFiles(root)
  const used = new Set()
  const usedBySource = new Map()
  for (const file of files) {
    const rel = path.relative(root, file).split(path.sep).join('/')
    const strings = []
    collectStrings(JSON.parse(fs.readFileSync(file, 'utf8')), strings)
    const set = new Set()
    for (const s of strings) for (const ch of s) if (!isIgnorableChar(ch)) set.add(ch)
    usedBySource.set(rel, set)
    for (const ch of set) used.add(ch)
  }
  const base = new Set()
  for (let i = 0x21; i < 0x7f; i++) base.add(String.fromCharCode(i))
  for (const ch of BASIC_PUNCT) base.add(ch)
  const l1 = gb2312(1)
  const l2 = gb2312(2)
  const body = new Set([...base, ...l1, ...used])
  const title = new Set([...body, ...l2])
  return { used, usedBySource, body, title, files: files.map((f) => path.relative(root, f).split(path.sep).join('/')), counts: { l1: l1.size, l2: l2.size } }
}

export function sortedText(set) {
  return [...set].sort((a, b) => a.codePointAt(0) - b.codePointAt(0)).join('')
}
