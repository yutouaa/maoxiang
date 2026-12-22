import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import subsetFont from 'subset-font'
import { beforeAll, describe, expect, it } from 'vitest'
import { ensureFonts } from '../../scripts/fonts/ensure.mjs'
import { checkCoverage } from '../../scripts/fonts/check.mjs'
import { collectCharsets } from '../../scripts/fonts/charset.mjs'
import { FONT_JOBS, ROOT, WEB_FONT } from '../../scripts/fonts/config.mjs'
import { readCmap } from '../../scripts/fonts/cmap.mjs'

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

  it('网页字体带 OFL 许可文本', () => {
    expect(fs.existsSync(WEB_FONT.license)).toBe(true)
  })
})

/** 解析 kai.css：每一片的文件与覆盖区间，按声明顺序 */
function webSlices() {
  const css = fs.readFileSync(WEB_FONT.css, 'utf8')
  return [...css.matchAll(/@font-face\{font-family:"([^"]+)";src:url\("\/fonts\/([^"]+)"\)[^}]*unicode-range:([^}]+)\}/g)].map(([, family, file, range]) => ({
    family,
    file,
    ranges: range.split(',').map((r) => {
      const [a, b] = r.slice(2).split('-')
      return [parseInt(a, 16), parseInt(b ?? a, 16)] as const
    }),
  }))
}

/** 浏览器的取法：后声明的优先，区间含这个字且字体里真有字形才用它 */
function sliceFor(ch: string, slices: ReturnType<typeof webSlices>, cmaps: Map<string, Set<number>>) {
  const cp = ch.codePointAt(0)!
  return [...slices].reverse().find((s) => s.ranges.some(([a, b]) => cp >= a && cp <= b) && cmaps.get(s.file)!.has(cp))
}

describe('网页楷体分片', () => {
  let slices: ReturnType<typeof webSlices>
  let cmaps: Map<string, Set<number>>
  const load = () => ({ slices, cmaps })

  // readCmap 读不了 woff2：先用 subset-font 转回 TrueType（字符取全集，不会丢字形）
  beforeAll(async () => {
    slices = webSlices()
    const all = [...collectCharsets().title].join('')
    cmaps = new Map()
    for (const s of slices) {
      const ttf = await subsetFont(fs.readFileSync(path.join(path.dirname(WEB_FONT.css), s.file)), all, { targetFormat: 'truetype' })
      cmaps.set(s.file, new Set(readCmap(ttf).keys()))
    }
  }, 240_000)

  it('声明的文件都在，family 与 globals.css 的 --font-kai 一致', () => {
    const { slices } = load()
    expect(slices.length).toBeGreaterThan(2)
    for (const s of slices) {
      expect(s.family).toBe(WEB_FONT.family)
      expect(fs.existsSync(path.join(path.dirname(WEB_FONT.css), s.file)), s.file).toBe(true)
    }
    const css = fs.readFileSync(path.join(ROOT, 'app', 'globals.css'), 'utf8')
    expect(css).toMatch(new RegExp(`--font-kai:[^;]*"${WEB_FONT.family}"`))
  })

  it('标题字体里的字，网页上也都取得到', () => {
    const { slices, cmaps } = load()
    const title = cmapOf('title')
    const missing = [...collectCharsets().title].filter((c) => title.has(c.codePointAt(0)!) && !sliceFor(c, slices, cmaps))
    expect(missing).toEqual([])
  })

  it('常见页面只要标题片与古籍片：干支、标题、引文不牵出其余分片', () => {
    const { slices, cmaps } = load()
    for (const ch of '甲子丙午庚亥毛相盘面流年解读分享生成') expect(sliceFor(ch, slices, cmaps)?.file, ch).toMatch(/^kai-title\./)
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
    // 古籍里个别字两片都没有（霞鹜文楷缺的两个字回退到系统字体），不会牵出 rest
    expect([...used].sort()).toEqual(['kai-lore', 'kai-title'])
  })

  it('标题片足够小', () => {
    const title = webSlices().at(-1)!
    expect(title.file).toMatch(/^kai-title\./)
    expect(fs.statSync(path.join(path.dirname(WEB_FONT.css), title.file)).size).toBeLessThan(220 * 1024)
  })
})
