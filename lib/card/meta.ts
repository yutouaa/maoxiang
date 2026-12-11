// 分享页 meta：给结果页的 generateMetadata 用。纯函数，不读数据库。
import type { Metadata } from 'next'

export interface ShareMetaInput {
  origin: string
  species: string
  id: string
  /** 页面标题，如「橘子的命格」 */
  title: string
  description: string
  siteName: string
}

export const OG_IMAGE_SIZE = { width: 1200, height: 630 } as const

export function cardImageUrl(origin: string, species: string, id: string, variant: 'card' | 'og'): string {
  return `${origin}/api/${species}/card/${id}${variant === 'og' ? '.og' : ''}.png`
}

export function buildShareMetadata(i: ShareMetaInput): Metadata {
  const og = cardImageUrl(i.origin, i.species, i.id, 'og')
  return {
    title: i.title,
    description: i.description,
    // 结果链接匿名、不可猜，但也不让搜索引擎收录
    robots: { index: false, follow: false },
    openGraph: {
      type: 'website',
      locale: 'zh_CN',
      siteName: i.siteName,
      title: i.title,
      description: i.description,
      images: [{ url: og, width: OG_IMAGE_SIZE.width, height: OG_IMAGE_SIZE.height, alt: i.title }],
    },
    twitter: { card: 'summary_large_image', title: i.title, description: i.description, images: [og] },
  }
}
