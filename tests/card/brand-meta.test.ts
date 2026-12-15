import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { BRAND_OG_PATH, brandImageUrl, buildBrandShareMetadata } from '../../lib/card/brand-meta'
import { OG_IMAGE_SIZE } from '../../lib/card/meta'

describe('首页分享预览 meta（纯函数）', () => {
  const input = { origin: 'https://site.example', title: '站名 · 口号', description: '一段描述', siteName: '站名', locale: 'zh_CN' }

  it('og:image 是带 origin 的绝对地址，尺寸 1200×630，alt 用标题', () => {
    const m = buildBrandShareMetadata(input)
    expect(brandImageUrl('https://site.example')).toBe('https://site.example/api/brand/og.png')
    expect(m.openGraph).toMatchObject({
      type: 'website',
      locale: 'zh_CN',
      siteName: '站名',
      title: '站名 · 口号',
      description: '一段描述',
      images: [{ url: 'https://site.example/api/brand/og.png', width: OG_IMAGE_SIZE.width, height: OG_IMAGE_SIZE.height, alt: '站名 · 口号' }],
    })
    expect(OG_IMAGE_SIZE).toEqual({ width: 1200, height: 630 })
  })

  it('twitter 用大图卡，并带同一张图', () => {
    const m = buildBrandShareMetadata(input)
    expect(m.twitter).toMatchObject({ card: 'summary_large_image', title: '站名 · 口号', description: '一段描述', images: ['https://site.example/api/brand/og.png'] })
  })

  it('不设文档 title（沿用根布局的 default，不会被 template 套两遍），不加 noindex', () => {
    const m = buildBrandShareMetadata(input)
    expect(m.title).toBeUndefined()
    expect(m.robots).toBeUndefined()
  })

  it('父级没给的可选项不写出 undefined 键', () => {
    const m = buildBrandShareMetadata({ origin: 'http://h', title: 't' })
    expect(Object.keys(m.openGraph!).sort()).toEqual(['images', 'title', 'type'])
    expect(Object.keys(m.twitter!).sort()).toEqual(['card', 'images', 'title'])
  })

  it('路径常量与路由文件的位置一致', () => {
    expect(fs.existsSync(path.join(process.cwd(), 'app', ...BRAND_OG_PATH.replace(/^\//, '').split('/'), 'route.ts'))).toBe(true)
  })
})
