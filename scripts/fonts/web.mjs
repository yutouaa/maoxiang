// 网页字体（T6-1 的延伸）：楷体给古籍引文，宋体给标题、按钮与干支。没装这两种系统字体的设备靠它们显示。
// 按 unicode-range 切成几片，浏览器只下页面上真出现的那几片：
//   title  界面里短句与标题用的字、干支五行，一般页面只要这一片
//   lore   古籍引文与雅号用的字
//   rest-N 其余常用字，猫名这类用户输入的字落到哪片下哪片
// CSS 里同一个 font-family 范围重叠时，后声明的优先，所以顺序是 rest、lore、title。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import subsetFont from 'subset-font'
import { ROOT, isIgnorableChar } from './config.mjs'

const BASE = '，。、；：？！“”‘’（）《》〈〉·—…〔〕「」『』〇×％%＋－' + '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥金木水火土无'
/** 超过这个长度的文案是正文，正文用系统黑体，不算进标题那一片（万一用到，也会由 rest 片补上） */
const SHORT = 16

function walkFiles(dir, match, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name)
    if (ent.isDirectory()) walkFiles(p, match, out)
    else if (match(ent.name)) out.push(p)
  }
  return out
}

function strings(value, out) {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) for (const v of value) strings(v, out)
  else if (value && typeof value === 'object') for (const v of Object.values(value)) strings(v, out)
  return out
}

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))

function addChars(set, text) {
  for (const ch of text) if (!isIgnorableChar(ch)) set.add(ch)
}

function speciesDirs(root) {
  const dir = path.join(root, 'species')
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name))
}

/**
 * 三组字符。all 是网页字体要覆盖的全部字（标题字体的字符集）。
 * @returns {{ title: Set<string>, lore: Set<string>, rest: string[] }}
 */
export function webCharsets(all, root = ROOT) {
  const title = new Set()
  const lore = new Set()
  for (let cp = 0x21; cp <= 0x7e; cp++) title.add(String.fromCodePoint(cp))
  addChars(title, BASE)

  for (const dir of speciesDirs(root)) {
    for (const f of ['copy.json', 'features.json', 'pack.json', 'card.json']) {
      const p = path.join(dir, f)
      if (!fs.existsSync(p)) continue
      for (const s of strings(readJson(p), [])) if ([...s].length <= SHORT) addChars(title, s)
    }
    for (const p of walkFiles(path.join(dir, 'lore'), (n) => /^03-.*\.json$/.test(n))) {
      const data = readJson(p)
      for (const e of Array.isArray(data) ? data : (data.entries ?? data.items ?? [])) {
        addChars(lore, `${e.quote ?? ''}${e.entry_name ?? ''}${e.book ?? ''}`)
      }
    }
  }
  // 页面与组件里直接写的中文（站名、404 标题等）
  for (const d of ['app', 'components']) {
    for (const p of walkFiles(path.join(root, d), (n) => /\.tsx?$/.test(n))) {
      addChars(title, (fs.readFileSync(p, 'utf8').match(/"[^"\n]{1,16}"|>[^<>{}\n]{1,16}</g) ?? []).join('').replace(/[\x00-\x7f]/g, ''))
    }
  }

  for (const ch of title) lore.delete(ch)
  const rest = [...all].filter((c) => !title.has(c) && !lore.has(c)).sort((a, b) => a.codePointAt(0) - b.codePointAt(0))
  return { title, lore, rest }
}

const hex = (cp) => cp.toString(16).toUpperCase()

/** 把字符集写成 unicode-range，连续的码点合并成区间。 */
export function unicodeRange(chars) {
  const cps = [...chars].map((c) => c.codePointAt(0)).sort((a, b) => a - b)
  const out = []
  for (let i = 0; i < cps.length; i++) {
    let j = i
    while (j + 1 < cps.length && cps[j + 1] === cps[j] + 1) j++
    out.push(i === j ? `U+${hex(cps[i])}` : `U+${hex(cps[i])}-${hex(cps[j])}`)
    i = j
  }
  return out.join(',')
}

export async function buildWebFont({ font, data, licenseFile, all, root = ROOT, log = console.log }) {
  const dir = path.dirname(font.css)
  fs.mkdirSync(dir, { recursive: true })
  for (const n of fs.readdirSync(dir)) if (n.startsWith(`${font.id}-`) && n.endsWith('.woff2')) fs.rmSync(path.join(dir, n))

  const { title, lore, rest } = webCharsets(all, root)
  const size = Math.ceil(rest.length / font.restBlocks)
  const slices = []
  for (let i = 0; i < rest.length; i += size) {
    const chars = rest.slice(i, i + size)
    // rest 片只写首尾区间：中间夹着的 title、lore 字由后声明的那两片优先匹配
    slices.push({ name: `rest-${slices.length}`, chars, range: `U+${hex(chars[0].codePointAt(0))}-${hex(chars.at(-1).codePointAt(0))}` })
  }
  slices.push({ name: 'lore', chars: [...lore], range: unicodeRange(lore) })
  slices.push({ name: 'title', chars: [...title], range: unicodeRange(title) })

  const t0 = performance.now()
  // 先裁出全部要用的字、转成 TrueType，再从它切片：不必每片都把整套源字体解一遍
  const base = await subsetFont(data, slices.flatMap((s) => s.chars).join(''), { targetFormat: 'truetype' })
  const files = []
  const rules = []
  for (const s of slices) {
    const buf = await subsetFont(base, s.chars.join(''), { targetFormat: 'woff2' })
    // 文件名带内容哈希：可以长期缓存，换了字就换名
    const file = `${font.id}-${s.name}.${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8)}.woff2`
    fs.writeFileSync(path.join(dir, file), buf)
    files.push({ slice: s.name, file, bytes: buf.length, chars: s.chars.length })
    rules.push(`@font-face{font-family:"${font.family}";src:url("/fonts/${file}") format("woff2");font-weight:${font.weight};font-display:swap;unicode-range:${s.range}}`)
  }
  fs.writeFileSync(font.css, `${rules.join('\n')}\n`, 'utf8')
  fs.copyFileSync(licenseFile, font.license)
  const total = files.reduce((n, f) => n + f.bytes, 0)
  const main = files.find((f) => f.slice === 'title')
  log(`[fonts] web-${font.id.padEnd(5)} ${files.length} 片 共 ${(total / 1024).toFixed(0)} KB（标题片 ${(main.bytes / 1024).toFixed(0)} KB）  ${(performance.now() - t0).toFixed(0)} ms`)
  return files
}
