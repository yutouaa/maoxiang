// 首页的分享预览 meta：给 app/page.tsx 的 generateMetadata 用。纯函数，不读数据库、不做 I/O。
// OG 图是品牌图（app/api/brand/og.png），不属于任何物种；结果页的 meta 见 meta.ts。
import type { Metadata } from 'next'
import { OG_IMAGE_SIZE } from './meta'

/** 品牌图的路径。路由文件放在 app/api/brand/og.png/route.ts，tests/card/brand-meta.test.ts 核对两处一致 */
export const BRAND_OG_PATH = '/api/brand/og.png'

export function brandImageUrl(origin: string): string {
  return `${origin}${BRAND_OG_PATH}`
}

export interface BrandShareInput {
  origin: string
  title: string
  description?: string
  siteName?: string
  locale?: string
}

/**
 * Next 对 openGraph 是整块替换而不是逐字段合并：页面只要写了 openGraph，根布局里的 title、description、siteName、locale 就都没了，
 * 所以这里要把它们带上（调用方从父级元数据里取，不重复写一遍字符串）。不设 title：文档标题仍用根布局的 default，不会被 template 套两遍。
 */
export function buildBrandShareMetadata(i: BrandShareInput): Metadata {
  const image = brandImageUrl(i.origin)
  return {
    openGraph: {
      type: 'website',
      ...(i.locale ? { locale: i.locale } : {}),
      ...(i.siteName ? { siteName: i.siteName } : {}),
      title: i.title,
      ...(i.description ? { description: i.description } : {}),
      images: [{ url: image, width: OG_IMAGE_SIZE.width, height: OG_IMAGE_SIZE.height, alt: i.title }],
    },
    twitter: { card: 'summary_large_image', title: i.title, ...(i.description ? { description: i.description } : {}), images: [image] },
  }
}
