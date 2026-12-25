import crypto from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Font } from 'fonteditor-core'
import subsetFont from 'subset-font'
import { beforeAll, describe, expect, it } from 'vitest'
import RootLayout from '../../app/layout'
import { splitQuotes } from '../../components/result/format'
import { SEASON_STATES } from '../../lib/contracts'
import { defaultRender } from '../../lib/reading/citations'
import { ensureFonts } from '../../scripts/fonts/ensure.mjs'
import { checkCoverage } from '../../scripts/fonts/check.mjs'
import { collectCharsets } from '../../scripts/fonts/charset.mjs'
import { FONT_JOBS, NEIFU_CHARS, PIPELINE_VERSION, ROOT, WEB_FACES, WEB_KEEP_FEATURES, type WebFace } from '../../scripts/fonts/config.mjs'
import { fitTrueType } from '../../scripts/fonts/fit.mjs'
import { squeezePunctuation } from '../../scripts/fonts/squeeze.mjs'
import { readCmap } from '../../scripts/fonts/cmap.mjs'
import { READING_CHARS_FILE, pageChars, visibleText } from '../../scripts/fonts/page-chars.mjs'
import { commonReadingChars } from '../../scripts/fonts/reading-chars.mjs'
import { CHAR_SOURCES, buildWebFonts, faceCharsets, readSeasonStates } from '../../scripts/fonts/web.mjs'

const faceOf = (id: string) => WEB_FACES.find((f) => f.id === id)!
const KAI = faceOf('kai')
// 标题的小楷由两款拼成：内府小楷（song）为主，它不写的汉字由悠然小楷（youran）补
const SONG = faceOf('song')
const YOURAN = faceOf('youran')

function cmapOf(id: string) {
  const job = FONT_JOBS.find((j) => j.id === id)!
  return readCmap(fs.readFileSync(job.out))
}

beforeAll(async () => {
  await ensureFonts({ log: () => {} })
}, 240_000)

describe('字体子集覆盖', () => {
  it('缺字清单为空', () => {
    const r = checkCoverage()
    expect(r.missing, `缺字：${r.missing.map((m) => m.char).join('')}`).toEqual([])
  })

  it('所有古籍条目里出现过的字都被正文字体覆盖（含被过滤、不展示的条目）', () => {
    const lore = path.join(ROOT, 'species')
    const body = cmapOf('body')
    const missing: string[] = []
    for (const sp of fs.readdirSync(lore)) {
      const dir = path.join(lore, sp, 'lore')
      if (!fs.existsSync(dir)) continue
      for (const f of fs.readdirSync(dir).filter((n) => /^03-条目-.*\.json$/.test(n))) {
        const entries = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as { quote?: string }[]
        for (const e of entries) for (const ch of e.quote ?? '') if (!body.has(ch.codePointAt(0)!)) missing.push(ch)
      }
    }
    expect([...new Set(missing)]).toEqual([])
  })

  it('GB2312 一级字全部在正文字体里，一、二级字全部在标题字体或回退字体里', () => {
    const body = cmapOf('body')
    const title = cmapOf('title')
    const cs = collectCharsets()
    expect(cs.counts.l1).toBe(3755)
    expect(cs.counts.l2).toBe(3008)
    const missBody = [...cs.body].filter((c) => !body.has(c.codePointAt(0)!))
    expect(missBody).toEqual([])
    const missTitle = [...cs.title].filter((c) => !title.has(c.codePointAt(0)!) && !body.has(c.codePointAt(0)!))
    expect(missTitle).toEqual([])
  })

  it('猫名里常见的二级字（橘、咪、喵）能被标题字体渲染', () => {
    const title = cmapOf('title')
    for (const ch of '橘咪喵糯汤圆') expect(title.has(ch.codePointAt(0)!), ch).toBe(true)
  })

  it('检查器能发现缺字：临时目录里放一个 emoji 和一个生僻字', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'card-fonts-'))
    try {
      fs.mkdirSync(path.join(tmp, 'species', 'x'), { recursive: true })
      fs.writeFileSync(path.join(tmp, 'species', 'x', 'copy.json'), JSON.stringify({ hello: '你好🐱', rare: '\u{2FA1D}' }))
      const r = checkCoverage(tmp)
      const chars = r.missing.map((m) => m.char)
      expect(chars).toContain('🐱')
      expect(r.bySource['species/x/copy.json']).toContain('🐱')
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})

/** 解析一个 css：每一片的族名、字重、文件与覆盖区间，按声明顺序 */
function parseCss(css: string) {
  return [...css.matchAll(/@font-face\{font-family:"([^"]+)";src:url\("\/fonts\/([^"]+)"\)[^}]*font-weight:([^;]+);[^}]*unicode-range:([^}]+)\}/g)].map(([, family, file, weight, range]) => ({
    family,
    file,
    weight,
    ranges: range.split(',').map((r) => {
      const [a, b] = r.slice(2).split('-')
      return [parseInt(a, 16), parseInt(b ?? a, 16)] as const
    }),
  }))
}
type Slices = ReturnType<typeof parseCss>
type Cmaps = Map<string, Set<number>>

const webSlices = (face: WebFace) => parseCss(fs.readFileSync(face.css, 'utf8')).filter((s) => s.file.startsWith(`${face.id}-`))

/** 浏览器的取法：后声明的优先，区间含这个字且字体里真有字形才用它 */
function sliceFor(ch: string, slices: Slices, cmaps: Cmaps) {
  const cp = ch.codePointAt(0)!
  return [...slices].reverse().find((s) => s.ranges.some(([a, b]) => cp >= a && cp <= b) && cmaps.get(s.file)!.has(cp))
}

// readCmap 读不了 woff2：先用 subset-font 转回 TrueType（字符取全集，不会丢字形）
async function loadCmaps(dir: string, slices: Slices, all: string): Promise<Cmaps> {
  const cmaps: Cmaps = new Map()
  for (const s of slices) {
    const ttf = await subsetFont(fs.readFileSync(path.join(dir, s.file)), all, { targetFormat: 'truetype' })
    cmaps.set(s.file, new Set(readCmap(ttf).keys()))
  }
  return cmaps
}

/** GSUB 与 GPOS 里声明的特性标签 */
function layoutFeatureTags(ttf: Buffer): Set<string> {
  const dv = new DataView(ttf.buffer, ttf.byteOffset, ttf.byteLength)
  const tags = new Set<string>()
  const n = dv.getUint16(4)
  for (let i = 0; i < n; i++) {
    const rec = 12 + i * 16
    const name = ttf.toString('latin1', rec, rec + 4)
    if (name !== 'GSUB' && name !== 'GPOS') continue
    const table = dv.getUint32(rec + 8)
    const featureList = table + dv.getUint16(table + 6)
    const count = dv.getUint16(featureList)
    for (let k = 0; k < count; k++) tags.add(ttf.toString('latin1', featureList + 2 + k * 6, featureList + 6 + k * 6))
  }
  return tags
}

describe.each([KAI, SONG, YOURAN])('网页字体分片：$family', (face) => {
  let slices: Slices
  const dir = path.dirname(face.css)

  beforeAll(() => {
    slices = webSlices(face)
  })

  it('声明的文件都在，family 与 theme.css 的 --font-* 一致', () => {
    expect(slices.length).toBeGreaterThan(2)
    for (const s of slices) {
      expect(s.family).toBe(face.family)
      expect(s.weight).toBe(face.weight)
      expect(fs.existsSync(path.join(dir, s.file)), s.file).toBe(true)
    }
    const css = fs.readFileSync(path.join(ROOT, 'app', 'theme.css'), 'utf8')
    expect(css).toMatch(new RegExp(`--font-${face === KAI ? 'kai' : 'song'}:[^;]*"${face.family}"`))
    expect(fs.existsSync(face.license)).toBe(true)
  })

  it('rest 片数照配置，常用字集各一片，CSS 顺序是 rest 在前、常用字集按配置顺序在后', () => {
    const names = slices.map((s) => s.file.slice(face.id.length + 1).split('.')[0])
    const rest = names.filter((n) => n.startsWith('rest-'))
    expect(rest).toHaveLength(face.restBlocks)
    expect(names.slice(rest.length)).toEqual(face.sets.map((s) => s.name))
    expect(names.slice(0, rest.length)).toEqual(rest)
  })

  it('每个字只有声明靠后的那个常用字集带它，rest 片里没有常用字集的字', () => {
    const { sets, rest } = faceCharsets(face, collectCharsets().title, ROOT)
    const seen = new Set<string>()
    for (const s of sets) for (const c of s.chars) {
      expect(seen.has(c), c).toBe(false)
      seen.add(c)
    }
    expect(rest.filter((c) => seen.has(c))).toEqual([])
  })

  it('只保留白名单里的排版特性：没有 aalt、fwid、hwid、pwid 这类备用字形', async () => {
    const all = [...collectCharsets().title].join('')
    for (const s of slices) {
      const ttf = await subsetFont(fs.readFileSync(path.join(dir, s.file)), all, { targetFormat: 'truetype' })
      const extra = [...layoutFeatureTags(ttf)].filter((t) => !WEB_KEEP_FEATURES.includes(t))
      expect(extra, s.file).toEqual([])
    }
  })
})

describe('网页楷体分片', () => {
  let slices: Slices
  let cmaps: Cmaps

  beforeAll(async () => {
    slices = webSlices(KAI)
    cmaps = await loadCmaps(path.dirname(KAI.css), slices, [...collectCharsets().title].join(''))
  }, 240_000)

  it('干支、标点在共用片；古籍引文只落在常用字集里，不牵出 rest', () => {
    for (const ch of '甲子丙午庚亥毛相，。「」0A') expect(sliceFor(ch, slices, cmaps)?.file, ch).toMatch(/^kai-common\./)
    const lore = path.join(ROOT, 'species', 'cat', 'lore')
    const used = new Set<string>()
    for (const f of fs.readdirSync(lore).filter((n) => /^03-.*\.json$/.test(n))) {
      const data = JSON.parse(fs.readFileSync(path.join(lore, f), 'utf8'))
      for (const e of Array.isArray(data) ? data : (data.entries ?? data.items)) {
        for (const ch of e.quote as string) {
          const hit = sliceFor(ch, slices, cmaps)
          if (hit) used.add(hit.file.split('.')[0])
        }
      }
    }
    // 古籍里个别字哪片都没有（霞鹜文楷缺的两个字回退到系统字体），不会牵出 rest
    expect([...used].filter((n) => !KAI.sets.some((x) => n === `kai-${x.name}`))).toEqual([])
    expect(used).toContain('kai-lore')
  })

  it('共用片不超过 100 KB，其余常用片也不超过 100 KB，rest 每片不超过 30 KB', () => {
    expect(slices.at(-1)!.file).toMatch(/^kai-common\./)
    for (const x of slices) {
      const { size } = fs.statSync(path.join(path.dirname(KAI.css), x.file))
      expect(size, x.file).toBeLessThan((x.file.startsWith('kai-rest-') ? 30 : 100) * 1024)
    }
  })

  it('空格在共用片里：行高与基线由楷体自己定，不随各台设备的系统字体变', async () => {
    const [common, ...others] = slices.filter((x) => x.ranges.some(([from, to]) => from <= 0x20 && to >= 0x20))
    expect(common.file).toMatch(/^kai-common\./)
    expect(others).toEqual([])
    const ttf = await subsetFont(fs.readFileSync(path.join(path.dirname(KAI.css), common.file)), ' ', { targetFormat: 'truetype' })
    expect(readCmap(ttf).has(0x20)).toBe(true)
  })

  it('只有一个字重，声明成 400 到 900：强调的字不由浏览器人工加粗', () => {
    expect(new Set(slices.map((x) => x.weight))).toEqual(new Set(['400 900']))
  })

  it('代码按编号插进结果页的引文，连同「」，每个字都取得到，不落到 rest 片，也不会让「」换成别的字体', () => {
    const quoteFont = cmapOf('quote')
    const lore = path.join(ROOT, 'species', 'cat', 'lore')
    const quotes: string[] = ['']
    for (const f of fs.readdirSync(lore).filter((n) => /^03-.*\.json$/.test(n))) {
      const data = JSON.parse(fs.readFileSync(path.join(lore, f), 'utf8'))
      for (const e of Array.isArray(data) ? data : (data.entries ?? data.items)) quotes.push(e.quote as string)
    }
    const missing = new Set<string>()
    const viaRest = new Set<string>()
    for (const quote of quotes) {
      // ReadingView 的 RichText 用 splitQuotes 把「」包着的部分切出来，换楷体显示
      const parts = splitQuotes(`先说一句。${defaultRender({ id: 'x', quote, book: 'x', layer: 'x' })}再说一句。`).filter((p) => p.quoted)
      expect(parts, quote).toHaveLength(1)
      for (const ch of parts[0].text) {
        const hit = sliceFor(ch, slices, cmaps)
        if (!hit) {
          if (quoteFont.has(ch.codePointAt(0)!)) missing.add(ch)
        } else if (hit.file.startsWith('kai-rest-')) viaRest.add(ch)
      }
    }
    expect([...missing], '楷体字体里有、网页上却取不到的字').toEqual([])
    expect([...viaRest], '要靠 rest 片才取得到的字').toEqual([])
    for (const ch of '「」『』') expect(sliceFor(ch, slices, cmaps)?.file, ch).toMatch(/^kai-common\./)
  })
})

describe('网页标题字（两款小楷）分片', () => {
  let slices: Record<'song' | 'youran' | 'kai', Slices>
  let cmaps: Cmaps
  const all = () => [...collectCharsets().title]

  beforeAll(async () => {
    slices = { song: webSlices(SONG), youran: webSlices(YOURAN), kai: webSlices(KAI) }
    const text = all().join('')
    cmaps = new Map([...(await loadCmaps(path.dirname(SONG.css), [...slices.song, ...slices.youran], text)), ...(await loadCmaps(path.dirname(KAI.css), slices.kai, text))])
  }, 240_000)

  /** 标题的字体栈：内府小楷、悠然小楷、文楷，前一个没有才问后一个 */
  const fileFor = (ch: string) => (sliceFor(ch, slices.song, cmaps) ?? sliceFor(ch, slices.youran, cmaps) ?? sliceFor(ch, slices.kai, cmaps))?.file

  it('字体栈的顺序：内府小楷、悠然小楷、文楷', () => {
    expect(fs.readFileSync(path.join(ROOT, 'app', 'theme.css'), 'utf8')).toMatch(new RegExp(`--font-song: "${SONG.family}", "${YOURAN.family}", "${KAI.family}",`))
  })

  it('标题里的每个字都取得到；两款小楷都没有的只有几个古籍里的生僻字，由文楷补，也不会为它们白下一片', () => {
    const title = cmapOf('title')
    const chars = all().filter((c) => title.has(c.codePointAt(0)!))
    expect(chars.filter((c) => !fileFor(c))).toEqual([])
    const byKai = chars.filter((c) => /\p{Script=Han}/u.test(c) && fileFor(c)!.startsWith('kai-'))
    expect(byKai.length, byKai.join('')).toBeLessThanOrEqual(12)
    for (const c of byKai) {
      const cp = c.codePointAt(0)!
      expect([...slices.song, ...slices.youran].filter((s) => s.ranges.some(([a, b]) => cp >= a && cp <= b)).map((s) => s.file), c).toEqual([])
    }
  })

  it('内府小楷只写核对过的字：画错的、空白的、画成繁体的都不进它的区间', async () => {
    const source = readCmap(fs.readFileSync(SONG.file))
    expect([...NEIFU_CHARS].filter((c) => !source.has(c.codePointAt(0)!))).toEqual([])
    // 「从」画成「以」、「汪」画成「迋」、「庆」画成「戾」、「说」是空白、「丑」画成「醜」、「为盘观读」画成繁体
    for (const ch of '从汪庆尖油获营邮币说丑只为盘观读') {
      expect(NEIFU_CHARS.has(ch), ch).toBe(false)
      const cp = ch.codePointAt(0)!
      expect(slices.song.some((s) => s.ranges.some(([a, b]) => cp >= a && cp <= b)), ch).toBe(false)
      expect(fileFor(ch), ch).toMatch(/^youran-/)
    }
    for (const ch of '毛相命古籍甲乙丙丁子寅辰巳午未申酉') expect(fileFor(ch), ch).toMatch(/^song-/)
  })

  it('标点、数字、字母与空格由文楷出：行高和基线跟正文一样', () => {
    for (const ch of '，。、：「」『』（）0123456789abcXYZ ') {
      const cp = ch.codePointAt(0)!
      expect([...slices.song, ...slices.youran].filter((s) => s.ranges.some(([a, b]) => cp >= a && cp <= b)).map((s) => s.file), ch).toEqual([])
    }
    for (const ch of '，。「」『』09aZ') expect(fileFor(ch), ch).toMatch(/^kai-common\./)
  })

  it('猫名里的生僻字只拉一小片：rest 每片不超过 30 KB', () => {
    for (const [face, list] of [[SONG, slices.song], [YOURAN, slices.youran]] as const) {
      const rest = list.filter((s) => s.file.startsWith(`${face.id}-rest-`))
      expect(rest).toHaveLength(face.restBlocks)
      for (const s of rest) expect(fs.statSync(path.join(path.dirname(face.css), s.file)).size, s.file).toBeLessThan(30 * 1024)
    }
  })

  it('页面上写死的字不落到 rest：翻看古籍、三步成盘、也、就、回到首页、先登录、旺相休囚死、相貌与毛色', () => {
    for (const ch of '翻步也就首先旺相休囚死貌') expect(fileFor(ch), ch).toMatch(/^(song|youran)-(title|shared|result)\./)
  })

  it('首页与起盘页的标题、干支、五行只要 title 片：毛相、为猫咪起盘、翻看古籍、三步成盘、出生日期', () => {
    for (const ch of '毛相为猫咪起盘翻看古籍三步成出生日期甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥金木水火土无') expect(fileFor(ch), ch).toMatch(/^(song|youran)-title\./)
  })

  it('标题片足够小：两款加起来不超过 110 KB', () => {
    const title = [slices.song, slices.youran].map((list) => list.at(-1)!.file)
    expect(title.map((f) => f.split('.')[0])).toEqual(['song-title', 'youran-title'])
    expect(title.reduce((n, f) => n + fs.statSync(path.join(path.dirname(SONG.css), f)).size, 0)).toBeLessThan(110 * 1024)
  })

  it('两款小楷调成一样的字宽，字面中心对得齐，和文楷也对得齐（差不到 0.03em）', async () => {
    const center = async (face: WebFace, chars: string) => {
      const cut = await subsetFont(fs.readFileSync(face.pkg ? path.join(ROOT, 'node_modules', face.pkg, face.file) : face.file), chars, { targetFormat: 'truetype' })
      const ttf = Font.create(face.fit ? fitTrueType(cut, face.fit) : cut, { type: 'ttf', compound2simple: true }).get()
      const glyphs = ttf.glyf.filter((g) => g.contours?.length)
      expect(glyphs.length).toBeGreaterThan(20)
      const em = ttf.head.unitsPerEm
      if (face.fit) expect(new Set(glyphs.map((g) => g.advanceWidth))).toEqual(new Set([em]))
      const mean = (f: (g: (typeof glyphs)[number]) => number) => glyphs.reduce((n, g) => n + f(g), 0) / glyphs.length / em
      return { x: mean((g) => (g.xMin + g.xMax) / 2), y: mean((g) => (g.yMin + g.yMax) / 2) }
    }
    const [a, b, k] = await Promise.all([
      center(SONG, '毛相命面年月日柱起古籍知看解格甲乙丙丁戊己庚辛壬癸子寅辰巳午未申酉'),
      center(YOURAN, '为猫咪盘观读讲丑卯戌亥团糯汤圆缘时阳阴长银纯无号账总评测图条'),
      center(KAI, '毛相命面年月日柱起古籍知看解格甲乙丙丁戊己庚辛壬癸子寅辰巳午未申酉'),
    ])
    for (const x of [a.x, b.x]) expect(Math.abs(x - 0.5)).toBeLessThan(0.03)
    for (const y of [a.y, b.y]) expect(Math.abs(y - k.y)).toBeLessThan(0.03)
  })
})

describe('标点挤压（squeeze.mjs）', () => {
  /** 照 GPOS 里那条规则，查「前一个字后面跟着后一个字」时字宽加多少（em） */
  function pairAdjust(ttf: Buffer) {
    const table = (tag: string) => {
      for (let i = 0; i < ttf.readUInt16BE(4); i++) {
        const rec = 12 + i * 16
        if (ttf.toString('latin1', rec, rec + 4) === tag) return ttf.subarray(ttf.readUInt32BE(rec + 8), ttf.readUInt32BE(rec + 8) + ttf.readUInt32BE(rec + 12))
      }
      throw new Error(`没有 ${tag} 表`)
    }
    const gpos = table('GPOS')
    const lookup = gpos.readUInt16BE(8) + gpos.readUInt16BE(gpos.readUInt16BE(8) + 2)
    const pair = gpos.subarray(lookup + gpos.readUInt16BE(lookup + 6))
    const classes = (at: number) => new Map(Array.from({ length: pair.readUInt16BE(at + 2) }, (_, i) => [pair.readUInt16BE(at + 4 + i * 6), pair.readUInt16BE(at + 8 + i * 6)]))
    const [first, second] = [classes(pair.readUInt16BE(8)), classes(pair.readUInt16BE(10))]
    const glyphs = Font.create(ttf, { type: 'ttf' }).get().cmap
    const em = table('head').readUInt16BE(18)
    return ([a, b]: string) => {
      const [i, j] = [first.get(glyphs[a.codePointAt(0)!]) ?? 0, second.get(glyphs[b.codePointAt(0)!]) ?? 0]
      return pair.readInt16BE(16 + (i * pair.readUInt16BE(14) + j) * 2) / em
    }
  }
  const source = () => subsetFont(fs.readFileSync(path.join(ROOT, 'node_modules', KAI.pkg!, KAI.file)), '载猫，。、；：！？）」』》〉】〕（「『《〈【〔', { targetFormat: 'truetype' })

  it('两个标点挨着，前一个收掉半个字宽；标点挨着字、后引号紧跟前引号以外的不动', async () => {
    const adjust = pairAdjust(squeezePunctuation(await source()))
    for (const two of ['：「', '，《', '》《', '」，', '），', '。」', '（「']) expect(adjust(two), two).toBeCloseTo(-0.5, 2)
    for (const two of ['载：', '「猫', '猫，', '，猫', '「」']) expect(adjust(two), two).toBe(0)
  })

  it('字体自己带了字距规则就报错，不悄悄换掉', async () => {
    const once = squeezePunctuation(await source())
    expect(() => squeezePunctuation(once)).toThrow(/GPOS/)
  })

  it('只有写标点的文楷开着', () => {
    expect(WEB_FACES.filter((f) => f.squeeze).map((f) => f.id)).toEqual(['kai'])
  })
})

describe('网页字体取字规则（web.mjs）', () => {
  const fixture = (files: Record<string, string>) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'web-chars-'))
    for (const [rel, body] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
      fs.writeFileSync(path.join(root, rel), body)
    }
    return root
  }
  const titleOf = (root: string) => CHAR_SOURCES.title({ root }) as Set<string>

  it('旺相休囚死从 lib/contracts/chart.ts 的 SEASON_STATES 读，和代码里的是同一份', () => {
    expect(readSeasonStates()).toEqual([...SEASON_STATES])
    const title = titleOf(ROOT)
    for (const ch of SEASON_STATES) expect(title.has(ch), ch).toBe(true)
  })

  it('SEASON_STATES 的写法变了、读不到：报错，不悄悄漏字', () => {
    const root = fixture({ 'lib/contracts/chart.ts': 'export const STATES = ["旺"]' })
    try {
      expect(() => readSeasonStates(root)).toThrow(/SEASON_STATES/)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('JSX 文本可以跨行，但仍以 16 字为上限：长句里的字不进标题片', () => {
    const root = fixture({
      'app/a.tsx': ['<a>', '  回到首页', '</a>', '<p>', '  这一句话明显超过了十六个字所以只能算正文用黑体显示', '</p>', '<b>先登录，', '  再继续</b>'].join('\n'),
      'components/b.tsx': 'const x = ["短句", "这是一句超过了十六个字的字符串所以不算"]',
    })
    try {
      const title = titleOf(root)
      for (const ch of '回到首页先登录再继续短句') expect(title.has(ch), ch).toBe(true)
      for (const ch of '明显超过只能算黑体显示串所') expect(title.has(ch), ch).toBe(false)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('components/site.ts 的字符串不限长度，其他文件里的长字符串不收', () => {
    const root = fixture({
      'components/site.ts': 'export const A = "知道生日就能起盘，记得到家那天也行";',
      'components/other.ts': 'export const B = "这个长字符串不在整文件收集的名单里面所以不收";',
    })
    try {
      const title = titleOf(root)
      for (const ch of '知道生日就能起盘记得到家那天也行') expect(title.has(ch), ch).toBe(true)
      for (const ch of '这个长串不在整文件收集的名单里面所以') expect(title.has(ch), ch).toBe(false)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('取字规则变了要改 PIPELINE_VERSION：这一版是 10（web.mjs、page-chars.mjs、fit.mjs、squeeze.mjs 的代码不进输入指纹）', () => {
    expect(PIPELINE_VERSION).toBeGreaterThanOrEqual(10)
  })
})

describe('正文用字（page-chars.mjs）', () => {
  const sets = pageChars({ root: ROOT })
  const copy = JSON.parse(fs.readFileSync(path.join(ROOT, 'species', 'cat', 'copy.json'), 'utf8'))
  const missing = (value: unknown, ...have: Set<string>[]) => [...new Set(JSON.stringify(value).match(/[\u4e00-\u9ffe]/g) ?? [])].filter((c) => !have.some((x) => x.has(c)))

  it('一个字只进一份', () => {
    const all = Object.values(sets).flatMap((x) => [...x])
    expect(all.length).toBe(new Set(all).size)
  })

  it('首页与起盘页的文案全在 common；结果页、关于页的文案在 common、shared 和自己那一片', () => {
    expect(missing([copy.home, copy.input, copy.pet], sets.common)).toEqual([])
    expect(missing(copy.result, sets.common, sets.shared, sets.result)).toEqual([])
    expect(missing(copy.info, sets.common, sets.shared, sets.info)).toEqual([])
  })

  it('相处小建议的文案不落到 rest', () => {
    const care = JSON.parse(fs.readFileSync(path.join(ROOT, 'species', 'cat', 'care.json'), 'utf8'))
    expect(missing(care, sets.common, sets.shared, sets.result, sets.reading)).toEqual([])
  })

  it('reading-chars.txt 和评测录制对得上：重录之后要跑 node scripts/fonts/reading-chars.mjs', () => {
    const list = fs.readFileSync(path.join(ROOT, READING_CHARS_FILE), 'utf8').replace(/\s/g, '')
    expect(list).toBe(commonReadingChars(ROOT).join(''))
  })

  it('注释里的中文不算，字符串里的网址不会把后面的字吃掉', () => {
    expect(visibleText('const a = "看见" // 看不见\n/* 也看不见 */ const b = "https://x.cn/好"')).toMatch(/看见[\s\S]*好/)
    expect(visibleText('const a = "看见" // 躲\n/* 藏 */')).not.toMatch(/[躲藏]/)
  })
})

describe('子集特性白名单的守卫', () => {
  it('app、components 的 css 与 tsx 不出现 font-variant-east-asian、font-feature-settings：白名单去掉了 pwid、fwid、palt、hwid、aalt 等，真要用先放开对应特性', () => {
    const hit: string[] = []
    const walk = (dir: string) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, ent.name)
        if (ent.isDirectory()) walk(p)
        else if (/\.(css|tsx?)$/.test(ent.name) && /font-variant-east-asian|font-feature-settings|fontFeatureSettings|fontVariantEastAsian/.test(fs.readFileSync(p, 'utf8'))) hit.push(path.relative(ROOT, p))
      }
    }
    for (const d of ['app', 'components']) walk(path.join(ROOT, d))
    expect(hit).toEqual([])
  })

  it('白名单留着竖排（vert、vrt2）与标点挤压（halt、vhal、chws、vchw）要用的特性', () => {
    for (const tag of ['kern', 'vert', 'vrt2', 'halt', 'vhal', 'chws', 'vchw']) expect(WEB_KEEP_FEATURES).toContain(tag)
    for (const tag of ['aalt', 'fwid', 'hwid', 'pwid', 'palt']) expect(WEB_KEEP_FEATURES).not.toContain(tag)
  })
})

describe('字体声明 css 的哈希地址', () => {
  const cssOf = (face: WebFace) => path.basename(face.css, '.css')

  it('layout 引的 css 与配置里的一一对应，href 带的哈希就是 public/fonts 里文件当前内容的 sha256 前 8 位', () => {
    const html = renderToStaticMarkup(createElement(RootLayout, null, null))
    const hrefs = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="(\/fonts\/[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'))
    const want = [...new Set(WEB_FACES.map(cssOf))].sort()
    expect(hrefs.map((h) => h.split('?')[0].replace(/^\/fonts\//, '').replace(/\.css$/, '')).sort()).toEqual(want)
    for (const href of hrefs) {
      const name = href.split('?')[0].replace(/^\/fonts\//, '')
      const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'public', 'fonts', name))).digest('hex').slice(0, 8)
      expect(href).toBe(`/fonts/${name}?v=${hash}`)
    }
  })

  it('next.config.ts 给带 ?v= 的 css 长期缓存', async () => {
    const config = (await import('../../next.config')).default
    const rules = await config.headers!()
    const rule = rules.find((r) => r.source === '/fonts/:name(kai|song).css')!
    expect(rule.headers).toEqual([{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }])
    expect(rule.has).toEqual([{ type: 'query', key: 'v', value: '[0-9a-f]{8}' }])
    for (const face of WEB_FACES) expect(`/fonts/${cssOf(face)}.css`).toMatch(new RegExp('^/fonts/(kai|song)\\.css$'))
  })

  it('css 里 url 指向的 woff2 都在 public/fonts 里', () => {
    for (const face of WEB_FACES) {
      const css = fs.readFileSync(face.css, 'utf8')
      const urls = [...css.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1])
      expect(urls.length).toBeGreaterThan(0)
      for (const u of urls) expect(fs.existsSync(path.join(ROOT, 'public', u)), u).toBe(true)
    }
  })
})

describe('配置驱动：加一个字体面只改配置', () => {
  it('web.mjs、build.mjs、ensure.mjs 里没有写死具体的字体面', () => {
    for (const f of ['web.mjs', 'build.mjs', 'ensure.mjs']) {
      const code = fs.readFileSync(path.join(ROOT, 'scripts', 'fonts', f), 'utf8').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')
      expect(code, f).not.toMatch(/\b(kai|song|youran|neifu)\b/i)
    }
  })

  it('临时配置：同一个 family 两个字重各有自己的常用字集与 rest，写进同一个 css，每个字重都覆盖全部字，旧分片被清掉', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'web-faces-'))
    try {
      const out = path.join(tmp, 'out')
      fs.mkdirSync(out, { recursive: true })
      fs.writeFileSync(path.join(out, 'x400-old.deadbeef.woff2'), 'stale')
      fs.writeFileSync(path.join(out, 'keep.css'), '/* 不是本管线出的文件，不动 */')
      // 一个用命名来源（title，读 tmp 里的 species/x/copy.json），一个用函数来源
      fs.mkdirSync(path.join(tmp, 'species', 'x'), { recursive: true })
      fs.writeFileSync(path.join(tmp, 'species', 'x', 'copy.json'), JSON.stringify({ a: '天地' }))
      const source = { pkg: KAI.pkg, file: KAI.file, licenseFile: KAI.licenseFile }
      const faces: WebFace[] = [
        // early 的字全被后声明的 late 认走，所以不出片；late 里 地 也在 title 里，归声明靠后的 late
        { ...source, id: 'x400', family: 'Test Face', weight: '400', css: path.join(out, 't.css'), license: path.join(out, 'OFL-t.txt'), restBlocks: 3, sets: [{ name: 'early', source: () => '地玄' }, { name: 'late', source: (ctx: { root: string }) => `玄黄${ctx.root === tmp ? '宇' : ''}` }, { name: 'title', source: 'title' }] },
        { ...source, id: 'x700', family: 'Test Face', weight: '700', css: path.join(out, 't.css'), license: path.join(out, 'OFL-t.txt'), restBlocks: 2, sets: [{ name: 'core', source: () => '日月' }] },
      ]
      const all = new Set([...'天地玄黄宇宙洪荒日月盈昃辰宿列张'])
      const sourcePkg = createRequire(import.meta.url).resolve(`${KAI.pkg}/package.json`)
      const srcDir = path.dirname(sourcePkg)
      const manifest = await buildWebFonts({
        faces,
        loadSource: (f: WebFace) => ({ data: fs.readFileSync(path.join(srcDir, f.file)), license: path.resolve(srcDir, f.licenseFile) }),
        all,
        root: tmp,
        log: () => {},
      })
      const names = (id: string) => manifest.filter((m) => m.face === id).map((m) => m.slice)
      expect(names('x400')).toEqual(['rest-0', 'rest-1', 'rest-2', 'late', 'title'])
      expect(names('x700')).toEqual(['rest-0', 'rest-1', 'core'])
      for (const m of manifest) expect(fs.existsSync(path.join(out, m.file)), m.file).toBe(true)
      expect(fs.existsSync(path.join(out, 'x400-old.deadbeef.woff2'))).toBe(false)
      expect(fs.existsSync(path.join(out, 'keep.css'))).toBe(true)
      expect(fs.existsSync(path.join(out, 'OFL-t.txt'))).toBe(true)

      const slices = parseCss(fs.readFileSync(path.join(out, 't.css'), 'utf8'))
      expect([...new Set(slices.map((s) => `${s.family}:${s.weight}`))]).toEqual(['Test Face:400', 'Test Face:700'])
      const cmaps = await loadCmaps(out, slices, [...all].join(''))
      for (const weight of ['400', '700']) {
        const mine = slices.filter((s) => s.weight === weight)
        const missing = [...all].filter((c) => !sliceFor(c, mine, cmaps))
        expect(missing, `字重 ${weight} 没覆盖的字`).toEqual([])
      }
      // 常用字集优先于 rest：玄、黄、宇在 400 的 late 片里；天地在 title 片里（title 声明在最后）
      const at = (weight: string, ch: string) => sliceFor(ch, slices.filter((s) => s.weight === weight), cmaps)!.file.split('.')[0]
      expect(at('400', '玄')).toBe('x400-late')
      expect(at('400', '宇')).toBe('x400-late')
      expect(at('400', '地')).toBe('x400-title')
      expect(at('700', '日')).toBe('x700-core')
      expect(at('700', '玄')).toMatch(/^x700-rest-/)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  }, 120_000)

  it('accept 与 taken：不收的字不进片，区间在那里断开；前面的面写了的字也不进片，但区间不必断开', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'web-accept-'))
    try {
      const face = (id: string, more: Partial<WebFace>): WebFace => ({ ...KAI, id, family: id, css: path.join(tmp, `${id}.css`), license: path.join(tmp, 'l.txt'), restBlocks: 1, spaceIn: undefined, sets: [{ name: 'core', source: () => '一丁' }], ...more })
      const dir = path.dirname(createRequire(import.meta.url).resolve(`${KAI.pkg}/package.json`))
      const all = new Set([...'一丁七万丈三上下，'])
      const manifest = await buildWebFonts({
        faces: [face('first', { accept: (c) => '一七三'.includes(c) }), face('second', { accept: (c) => c !== '，' && c !== '上', taken: new Set('一七三') })],
        loadSource: () => ({ data: fs.readFileSync(path.join(dir, KAI.file)), license: path.resolve(dir, KAI.licenseFile) }),
        all,
        root: tmp,
        log: () => {},
      })
      expect(manifest.map((m) => [m.face, m.slice, m.chars])).toEqual([['first', 'rest-0', 2], ['first', 'core', 1], ['second', 'rest-0', 3], ['second', 'core', 1]])
      const covers = (id: string, ch: string) => parseCss(fs.readFileSync(path.join(tmp, `${id}.css`), 'utf8')).some((s) => s.ranges.some(([a, b]) => ch.codePointAt(0)! >= a && ch.codePointAt(0)! <= b))
      expect([...all].filter((c) => covers('first', c)).join('')).toBe('一七三')
      // 三夹在万、丈和下中间：由 first 写，second 的区间照样盖过去；上、逗号谁都不收，不在任何区间里
      expect([...all].filter((c) => covers('second', c)).join('')).toBe('丁万丈三下')
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  }, 60_000)

  it('id 重复、字集来源不存在都会报错，不会悄悄出错片', async () => {
    const f = { ...SONG, css: '/dev/null/x.css' } as WebFace
    await expect(buildWebFonts({ faces: [f, f], loadSource: () => ({ data: Buffer.alloc(0), license: '' }), all: new Set(), log: () => {} })).rejects.toThrow(/id/)
    expect(() => faceCharsets({ ...SONG, sets: [{ name: 'q', source: 'nope' }] } as WebFace, new Set(['天']), ROOT)).toThrow(/nope/)
  })
})
