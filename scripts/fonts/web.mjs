// 网页字体（T6-1 的延伸）：楷体给古籍引文与正文，小楷给标题、按钮与干支（两款小楷拼成，见 config.mjs）。各台设备都用这几种，看到的才一样。
// 配置驱动：config.mjs 的 WEB_FACES 列出每个字体面（族名、字重、字体源、常用字集、rest 片数），本文件按列表出片与 css，
// 不认识具体的哪一个字体。加一个面、加一个字重，只改 config.mjs。
// 按 unicode-range 切成几片，浏览器只下页面上真出现的那几片：
//   常用字集（sets）                      小楷：title（首页与起盘页的标题、干支、界面短句）、shared、result 与 lore；楷体：全站共用的 common 一片，加上各页自己的一片
//   rest-N                               其余常用字，猫名这类用户输入的字落到哪片下哪片
// CSS 里同一个 font-family 范围重叠时，后声明的优先，所以顺序是 rest、再按 sets 的声明顺序。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import subsetFont from 'subset-font'
import { readCmap } from './cmap.mjs'
import { ROOT, WEB_KEEP_FEATURES, isIgnorableChar } from './config.mjs'
import { fitTrueType } from './fit.mjs'
import { pageChars } from './page-chars.mjs'
import { addChars, readJson, speciesDirs, strings, walkFiles } from './sources.mjs'
import { squeezePunctuation } from './squeeze.mjs'

// 标题字集的固定部分：标点、干支五行，和代码里拼出来、扫描扫不到的字。
// 「」『』：lib/reading/citations.ts 的 defaultRender 给引文套的括号，结果页用楷体显示（tests/card/fonts.test.ts 核对每个字都取得到）。
// 貌：解读生成失败时的降级解读（lib/platform/fallback-reading.ts）与 mock 模式的小节标题「相貌与毛色」，用标题字显示。
const BASE = '，。、；：？！“”‘’（）《》〈〉·—…〔〕「」『』〇×％%＋－' + '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥金木水火土无' + '貌'
/** 超过这个长度的文案是正文，正文用楷体（用字另由 page-chars.mjs 收），不算进标题片（万一用到，也会由 rest 片补上）。多行 JSX 文本也按这个上限，别放大：放到 40 会把正文里的字白塞进标题片 */
const SHORT = 16
/** 这些文件里所有双引号字符串都算进标题片，不看长度：站名、口号、首页收尾句等跨页面共用的常量，其中有一句 17 字（SITE_CLOSING） */
const WHOLE_FILE_LITERALS = ['components/site.ts']
/** 每个物种目录下，里面 16 字以内的字符串都算进标题片的文件。新增一份页面用的文案/数据文件（如 care.json 的卡片标题、印章字）要加在这里，e2e/fonts.spec.ts 的页面请求表会兜底 */
const TITLE_SPECIES_FILES = ['copy.json', 'features.json', 'pack.json', 'card.json', 'care.json']
/** 旺相休囚死的出处：lib/contracts/chart.ts 的 SEASON_STATES，盘面「在月令中为「囚」」用标题字显示 */
const SEASON_STATES_FILE = 'lib/contracts/chart.ts'

/** 读 SEASON_STATES（旺相休囚死）。文件在却找不到那一行就报错：悄悄漏字正是这里要防的事 */
export function readSeasonStates(root = ROOT) {
  const p = path.join(root, SEASON_STATES_FILE)
  if (!fs.existsSync(p)) return []
  const m = fs.readFileSync(p, 'utf8').match(/export const SEASON_STATES\s*=\s*\[([^\]]*)\]/)
  if (!m) throw new Error(`${SEASON_STATES_FILE} 里找不到 SEASON_STATES，字体取字规则（scripts/fonts/web.mjs）要跟着改`)
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1])
}

/**
 * 页面与组件源码里直接写的中文：
 *  - 双引号字符串，16 字以内、写在一行里；
 *  - JSX 文本 `>文字<`，16 字以内，可以跨行（缩进与换行折成一个空格再数字数）；
 *  - WHOLE_FILE_LITERALS 里的文件，所有双引号字符串不限长度。
 */
function sourceLiterals(root, out) {
  for (const d of ['app', 'components']) {
    for (const p of walkFiles(path.join(root, d), (n) => /\.tsx?$/.test(n))) {
      const src = fs.readFileSync(p, 'utf8')
      for (const m of src.matchAll(/"([^"\n]{1,16})"/g)) addChars(out, m[1])
      for (const m of src.matchAll(/>([^<>{}]{1,400}?)</g)) {
        const text = m[1].replace(/\s+/g, ' ').trim()
        if ([...text].length <= SHORT) addChars(out, text)
      }
    }
  }
  for (const rel of WHOLE_FILE_LITERALS) {
    const p = path.join(root, rel)
    if (!fs.existsSync(p)) continue
    for (const m of fs.readFileSync(p, 'utf8').matchAll(/"([^"\n]*)"/g)) addChars(out, m[1])
  }
}

/** title：界面里短句与标题用的字、干支五行、ASCII 与标点 */
function titleChars({ root }) {
  const title = new Set()
  for (let cp = 0x21; cp <= 0x7e; cp++) title.add(String.fromCodePoint(cp))
  addChars(title, BASE)
  addChars(title, readSeasonStates(root).join(''))
  for (const dir of speciesDirs(root)) {
    for (const f of TITLE_SPECIES_FILES) {
      const p = path.join(dir, f)
      if (!fs.existsSync(p)) continue
      for (const s of strings(readJson(p), [])) if ([...s].length <= SHORT) addChars(title, s)
    }
  }
  sourceLiterals(root, title)
  return title
}

/** 古籍条目里要显示的文字：textOf 取哪几段不同，标题字与楷体收的范围就不同 */
function entryChars({ root }, textOf) {
  const out = new Set()
  for (const dir of speciesDirs(root)) {
    for (const p of walkFiles(path.join(dir, 'lore'), (n) => /^03-.*\.json$/.test(n))) {
      const data = readJson(p)
      for (const e of Array.isArray(data) ? data : (data.entries ?? data.items ?? [])) for (const text of textOf(e)) addChars(out, text ?? '')
    }
  }
  return out
}

/** 词条页 H1 没有雅号时取引文前这么多字（components/lore/load.ts 的 entryTitle） */
const TITLE_QUOTE = 16
/** lore：古籍两页的标题用字，雅号、书名、门类，和没有雅号的那些条目的引文开头 */
const loreChars = (ctx) => entryChars(ctx, (e) => [e.entry_name, e.book, e.men, e.entry_name ? '' : [...(e.quote ?? '')].slice(0, TITLE_QUOTE).join('')])

/** 楷体还写词条页的出处表（components/lore/LoreEntryView.tsx）：卷、门、层级、标记、所引的书 */
const loreBodyChars = (ctx) => entryChars(ctx, (e) => [e.quote, e.entry_name, e.book, e.juan, e.men, e.source_layer, e.source_marker, e.cited_book])

const fixedChars = () => [...Array.from({ length: 0x7e - 0x21 + 1 }, (_, i) => String.fromCharCode(0x21 + i)), ...BASE]

/** 标题字按页面分片：pick 挑出 title 里属于这几类页面的字，用字表与楷体同一份（page-chars.mjs） */
const titleOf = (pick) => (ctx) => {
  const pages = pageChars(ctx)
  const fixed = new Set(fixedChars())
  return [...titleChars(ctx)].filter((ch) => pick(ch, pages, fixed))
}

const inShared = (ch, pages) => pages.shared.has(ch) || pages.quiz.has(ch) || pages.info.has(ch)

/** 命名字集来源。config.mjs 的 sets[].source 写名字；也可以直接写一个 (ctx) => Iterable<string> 的函数。page- 开头的几份是正文用字，见 page-chars.mjs */
export const CHAR_SOURCES = {
  title: titleChars,
  'title-common': titleOf((ch, pages, fixed) => fixed.has(ch) || pages.common.has(ch)),
  // 测验、关于这几页独有的标题字只有十来个，并进共用的一片
  'title-shared': titleOf((ch, pages) => inShared(ch, pages)),
  // 结果页，和哪一类页面都没认领的字
  'title-result': titleOf((ch, pages, fixed) => !fixed.has(ch) && !pages.common.has(ch) && !inShared(ch, pages)),
  lore: loreChars,
  'page-lore': loreBodyChars,
  'page-common': (ctx) => [...fixedChars(), ...pageChars(ctx).common],
  'page-shared': (ctx) => pageChars(ctx).shared,
  'page-result': (ctx) => pageChars(ctx).result,
  'page-quiz': (ctx) => pageChars(ctx).quiz,
  'page-info': (ctx) => pageChars(ctx).info,
  'page-reading': (ctx) => [...readSeasonStates(ctx.root).join(''), ...pageChars(ctx).reading],
}

const byCodepoint = (a, b) => a.codePointAt(0) - b.codePointAt(0)

/**
 * 一个字体面的字集：各常用字集（后声明的优先，同一个字只留在最后一个含它的集里；空集不出片）与 rest（all 里其余的字，按码位排）。
 * face.accept 不收的、face.taken 里的字两边都没有。
 * @returns {{ sets: { name: string, chars: string[] }[], rest: string[] }}
 */
export function faceCharsets(face, all, root = ROOT) {
  const ctx = { root }
  const mine = (c) => (!face.accept || face.accept(c)) && !face.taken?.has(c)
  const named = face.sets.map((s) => {
    const fn = typeof s.source === 'function' ? s.source : CHAR_SOURCES[s.source]
    if (!fn) throw new Error(`字体面 ${face.id}：字集 ${s.name} 的来源 ${String(s.source)} 不存在（已有：${Object.keys(CHAR_SOURCES).join('、')}，或写一个函数）`)
    return { name: s.name, chars: new Set([...fn(ctx)].filter((c) => !isIgnorableChar(c) && mine(c))) }
  })
  const claimed = new Set()
  for (let i = named.length - 1; i >= 0; i--) {
    named[i].chars = new Set([...named[i].chars].filter((c) => !claimed.has(c)))
    for (const c of named[i].chars) claimed.add(c)
  }
  const rest = [...all].filter((c) => mine(c) && !claimed.has(c)).sort(byCodepoint)
  return { sets: named.filter((s) => s.chars.size > 0).map((s) => ({ name: s.name, chars: [...s.chars].sort(byCodepoint) })), rest }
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

/** 从 from 到 to 的一段区间，在 holes 里的字那里断开 */
function spanRange(from, to, holes) {
  const cuts = [...holes].map((c) => c.codePointAt(0)).filter((cp) => cp > from && cp < to).sort((a, b) => a - b)
  const out = []
  let start = from
  for (const cp of [...cuts, to + 1]) {
    if (cp > start) out.push(start === cp - 1 ? `U+${hex(start)}` : `U+${hex(start)}-${hex(cp - 1)}`)
    start = cp + 1
  }
  return out.join(',')
}

/**
 * 一个面要出的片，按 CSS 声明顺序：rest 在前，常用字集按配置顺序在后。
 * supported 是字体源里真有的字。源里没有、或不归这个面写的字不能写进任何一片的区间：写了，浏览器会为它下一片，下完才发现没有，再去找下一个字体。
 */
function planSlices(face, all, root, supported) {
  const charsets = faceCharsets(face, all, root)
  const has = (c) => supported.has(c.codePointAt(0))
  // 不归这个面写的字：源里没有的，和 face.accept 不收的。face.taken 里的不算：浏览器先问前面的面，轮不到这里
  const missing = new Set([...all].filter((c) => !face.taken?.has(c) && (!has(c) || (face.accept && !face.accept(c)))))
  const sets = charsets.sets.map((s) => ({ ...s, chars: s.chars.filter(has) }))
  const rest = charsets.rest.filter(has)
  const slices = []
  if (face.restBlocks > 0 && rest.length) {
    // 按比例切，片数正好是 restBlocks，每片字数最多差一个
    const blocks = Math.min(face.restBlocks, rest.length)
    const cut = (n) => Math.floor((n * rest.length) / blocks)
    for (let n = 0; n < blocks; n++) {
      const chars = rest.slice(cut(n), cut(n + 1))
      // rest 片只写首尾区间：中间夹着的常用字由后声明的那些片优先匹配；只在不归这个面写的字那里断开
      slices.push({ name: `rest-${slices.length}`, kind: 'rest', chars, range: spanRange(chars[0].codePointAt(0), chars.at(-1).codePointAt(0), missing) })
    }
  }
  for (const s of sets) {
    const chars = s.name === face.spaceIn ? [' ', ...s.chars] : s.chars
    slices.push({ name: s.name, kind: 'set', chars, range: unicodeRange(chars) })
  }
  return slices
}

/** 给输入指纹用：每个面的每个常用字集的字，加上出片规则里会随配置变的部分 */
export function faceFingerprintParts(face, all, root = ROOT) {
  const { sets, rest } = faceCharsets(face, all, root)
  return [`web:${face.id}:${face.family}:${face.weight}:rest${face.restBlocks}:space=${face.spaceIn ?? ''}:metrics=${face.metrics ?? ''}:features=${(face.keepFeatures ?? WEB_KEEP_FEATURES).join(',')}:fit=${JSON.stringify(face.fit ?? null)}:squeeze=${face.squeeze ?? ''}:sets=${face.sets.map((s) => s.name).join(',')}`, ...(face.accept || face.taken ? [`web-rest:${face.id}:${rest.join('')}`] : []), ...sets.map((s) => `web-set:${face.id}:${s.name}:${s.chars.join('')}`)]
}

async function buildFace({ face, data, all, root, log, produced }) {
  fs.mkdirSync(path.dirname(face.css), { recursive: true })
  const t0 = performance.now()
  // 先裁出全部要用的字、转成 TrueType，再从它切片：不必每片都把整套源字体解一遍
  const wanted = faceCharsets(face, all, root)
  const text = [face.spaceIn ? ' ' : '', ...wanted.rest, ...wanted.sets.flatMap((s) => s.chars)].join('')
  const cut = await subsetFont(data, text, { targetFormat: 'truetype' })
  const fitted = face.fit ? fitTrueType(cut, face.fit) : cut
  const base = face.squeeze ? squeezePunctuation(fitted, face.squeeze) : fitted
  const slices = planSlices(face, all, root, readCmap(base))
  const keepFeatures = face.keepFeatures ?? WEB_KEEP_FEATURES
  const files = []
  const rules = []
  for (const s of slices) {
    const buf = await subsetFont(base, s.chars.join(''), { targetFormat: 'woff2', keepFeatures })
    // 文件名带内容哈希：可以长期缓存，换了字就换名
    const file = `${face.id}-${s.name}.${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8)}.woff2`
    fs.writeFileSync(path.join(path.dirname(face.css), file), buf)
    produced.add(path.join(path.dirname(face.css), file))
    files.push({ face: face.id, slice: s.name, file, bytes: buf.length, chars: s.chars.length })
    rules.push(`@font-face{font-family:"${face.family}";src:url("/fonts/${file}") format("woff2");font-weight:${face.weight};font-display:swap;${face.metrics ? `${face.metrics};` : ''}unicode-range:${s.range}}`)
  }
  const kb = (n) => `${(n / 1024).toFixed(0)} KB`
  const sets = files.filter((f, i) => slices[i].kind === 'set').map((f) => `${f.slice} ${kb(f.bytes)}`).join('、')
  const restFiles = files.filter((f, i) => slices[i].kind === 'rest')
  log(`[fonts] web-${face.id.padEnd(5)} ${files.length} 片 共 ${kb(files.reduce((n, f) => n + f.bytes, 0))}（${sets}；rest ${restFiles.length} 片，每片约 ${restFiles.length ? kb(restFiles.reduce((n, f) => n + f.bytes, 0) / restFiles.length) : '0 KB'}）  ${(performance.now() - t0).toFixed(0)} ms`)
  return { files, rules }
}

/**
 * 按 faces 列表出全部网页字体：每个面的分片 woff2，每个 css 路径一个声明文件，OFL 文本，清掉不再用的旧 woff2。
 * @param {{ faces: object[], loadSource: (face: object) => { data: Buffer, license: string }, all: Set<string>, root?: string, log?: (line: string) => void }} options
 * @returns {Promise<{ face: string, slice: string, file: string, bytes: number, chars: number }[]>}
 */
export async function buildWebFonts({ faces, loadSource, all, root = ROOT, log = console.log }) {
  const ids = faces.map((f) => f.id)
  if (new Set(ids).size !== ids.length) throw new Error(`字体面的 id 不能重复：${ids.join('、')}`)
  const produced = new Set()
  const manifest = []
  const cssRules = new Map()
  for (const face of faces) {
    const { data, license } = loadSource(face)
    const { files, rules } = await buildFace({ face, data, all, root, log, produced })
    manifest.push(...files)
    cssRules.set(face.css, [...(cssRules.get(face.css) ?? []), ...rules])
    fs.mkdirSync(path.dirname(face.license), { recursive: true })
    fs.copyFileSync(license, face.license)
  }
  for (const [css, rules] of cssRules) fs.writeFileSync(css, `${rules.join('\n')}\n`, 'utf8')
  // 清掉不再用的旧分片（只动「名字.8 位哈希.woff2」这种本管线出的文件）
  for (const dir of new Set(faces.map((f) => path.dirname(f.css)))) {
    for (const n of fs.readdirSync(dir)) {
      if (/\.[0-9a-f]{8}\.woff2$/.test(n) && !produced.has(path.join(dir, n))) fs.rmSync(path.join(dir, n))
    }
  }
  return manifest
}
