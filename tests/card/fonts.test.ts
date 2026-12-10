import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { ensureFonts } from '../../scripts/fonts/ensure.mjs'
import { checkCoverage } from '../../scripts/fonts/check.mjs'
import { collectCharsets } from '../../scripts/fonts/charset.mjs'
import { FONT_JOBS, ROOT } from '../../scripts/fonts/config.mjs'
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
    const web = FONT_JOBS.find((j) => j.target === 'woff2')!
    expect(fs.existsSync(web.out)).toBe(true)
    expect(fs.readdirSync(path.dirname(web.out)).some((n) => n.startsWith('OFL-'))).toBe(true)
  })
})
