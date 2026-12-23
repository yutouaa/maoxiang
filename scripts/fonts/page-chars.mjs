// 楷体承担全站正文，要收的字多，整片下载太大，所以按「哪些页面用到」分：
//   common   首页与起盘页用的字。访客先到这两页，每个页面也都要这一片
//   shared   账号、合盘、出错页用的字，和测验、结果、关于这几类里至少两类都用的字
//   result   只有结果页用的字
//   quiz     只有测验页用的字
//   info     只有关于、免责、古籍这几页用的字
//   reading  解读里常见而界面上没有的字：reading-chars.txt（取自录制的解读）、短语库、相处小建议、代码里拼的句子
// 一个字只进一份。漏掉的字由 rest 片兜底，页面照样显示，只是多下一小片；e2e/fonts.spec.ts 会把漏字报出来。
import fs from 'node:fs'
import path from 'node:path'
import { addChars, readJson, speciesDirs, strings, walkFiles } from './sources.mjs'

/** 每类页面的文案从哪儿来。copy：copy.json 的顶层键；data：物种目录下的数据文件；src：源码文件或目录 */
const PAGES = {
  home: { copy: ['name', 'home', 'pet'], src: ['app/page.tsx', 'app/layout.tsx', 'components/ui', 'components/home', 'components/site.ts', 'components/art/PetPortrait.tsx', 'components/art/PetSwapNote.tsx', 'components/art/ScrollArt.tsx'] },
  input: { copy: ['input'], src: ['app/[species]/page.tsx', 'components/input', 'components/pet-cutout'] },
  error: { src: ['app/not-found.tsx', 'app/error.tsx', 'components/api', 'lib/platform/errors.ts'] },
  account: { src: ['app/account', 'components/account', 'lib/auth/errors.ts'] },
  hepan: { data: ['hepan.json'], src: ['app/[species]/hepan', 'components/hepan'] },
  result: { copy: ['result'], data: ['features.json', 'pack.json'], src: ['app/[species]/r', 'components/result', 'components/photo', 'components/share'] },
  quiz: { data: ['quiz.json'], src: ['app/[species]/quiz', 'components/quiz'] },
  info: { copy: ['info', 'lore'], data: ['portraits.json'], src: ['app/[species]/about', 'app/[species]/legal', 'app/[species]/lore', 'components/info', 'components/lore', 'components/art/credits.ts'] },
}
const COMMON = ['home', 'input']
/** 这几类各自只多几十个字，不值得单独一片 */
const SHARED = ['error', 'account', 'hepan']
/** 首页竖排的古籍短句（app/page.tsx 的 pickQuotes 只在这个长度里挑吉语），也并进 common，首页就不必为几个字再下古籍片 */
const HOME_QUOTE_MAX = 12
const READING_DATA = ['care.json', 'rules/phrases.json']
const READING_SRC = ['lib/chart', 'lib/reading/facts.ts', 'lib/reading/terms.ts', 'lib/reading/writer.ts', 'lib/platform/fallback-reading.ts']
export const READING_CHARS_FILE = 'scripts/fonts/reading-chars.txt'

const HAN = /[\u2e80-\u9ffe\uf900-\ufaff]/

/** 源码里去掉注释之后还剩的中文，就是会显示的字（注释里的字不显示，收进来会把片撑大） */
export function visibleText(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
}

function sourceChars(root, rels, out) {
  for (const rel of rels) {
    const p = path.join(root, rel)
    if (!fs.existsSync(p)) continue
    const files = fs.statSync(p).isDirectory() ? walkFiles(p, (n) => /\.tsx?$/.test(n)) : [p]
    for (const f of files) addChars(out, [...visibleText(fs.readFileSync(f, 'utf8'))].filter((c) => HAN.test(c)).join(''))
  }
}

function dataChars(root, names, out) {
  for (const dir of speciesDirs(root)) {
    for (const n of names) {
      const p = path.join(dir, n)
      if (fs.existsSync(p)) addChars(out, strings(readJson(p), []).join(''))
    }
  }
}

function pageSet(root, page) {
  const out = new Set()
  for (const dir of speciesDirs(root)) {
    const p = path.join(dir, 'copy.json')
    if (!page.copy || !fs.existsSync(p)) continue
    const copy = readJson(p)
    for (const key of page.copy) addChars(out, strings(copy[key], []).join(''))
  }
  dataChars(root, page.data ?? [], out)
  sourceChars(root, page.src, out)
  return out
}

/** 首页另外要用、但不写在 copy.json 里的字：测验与合盘的入口（各自数据文件里的 homeEntry、homeNote），和竖排的古籍短句 */
function homeExtras(root, out) {
  for (const dir of speciesDirs(root)) {
    for (const n of ['quiz.json', 'hepan.json']) {
      const p = path.join(dir, n)
      const copy = fs.existsSync(p) ? readJson(p).copy : null
      if (copy) addChars(out, `${copy.homeEntry ?? ''}${copy.homeNote ?? ''}`)
    }
    for (const p of walkFiles(path.join(dir, 'lore'), (n) => /^03-.*\.json$/.test(n))) {
      const data = readJson(p)
      for (const e of Array.isArray(data) ? data : (data.entries ?? data.items ?? [])) {
        if (e.polarity === '褒' && [...(e.quote ?? '')].length <= HOME_QUOTE_MAX) addChars(out, e.quote)
      }
    }
  }
}

/** @returns {Record<'common' | 'shared' | 'result' | 'quiz' | 'info' | 'reading', Set<string>>} */
export function pageChars({ root }) {
  const sets = Object.entries(PAGES).map(([name, page]) => ({ name, chars: pageSet(root, page) }))
  const common = new Set(sets.filter((s) => COMMON.includes(s.name)).flatMap((s) => [...s.chars]))
  homeExtras(root, common)

  const reading = new Set()
  dataChars(root, READING_DATA, reading)
  sourceChars(root, READING_SRC, reading)
  const list = path.join(root, READING_CHARS_FILE)
  if (fs.existsSync(list)) addChars(reading, fs.readFileSync(list, 'utf8'))

  const out = { common, shared: new Set(), result: new Set(), quiz: new Set(), info: new Set(), reading: new Set() }
  for (const s of sets) {
    // 解读只出现在结果页上，所以结果页和解读都用的字算结果页独有；测验、关于这几页和解读都用的字算共用
    const others = [...sets.filter((o) => o !== s).map((o) => o.chars), ...(s.name === 'result' ? [] : [reading])]
    for (const ch of s.chars) {
      if (common.has(ch)) continue
      out[!SHARED.includes(s.name) && !others.some((o) => o.has(ch)) ? s.name : 'shared'].add(ch)
    }
  }
  for (const ch of reading) if (![out.common, out.shared, out.result].some((s) => s.has(ch))) out.reading.add(ch)
  return out
}
