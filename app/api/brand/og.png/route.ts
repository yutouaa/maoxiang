// GET /api/brand/og.png   首页的链接预览图 1200×630（品牌图：不属于任何物种，固定的一张）
// 只有分享时的爬虫会读它，浏览器端不请求，所以不影响 CSP 与「外域请求为 0」。
import { createBrandDeps, handleBrandOgRequest } from '@/lib/card/brand-handler'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// 缓存状态放在模块作用域，同一个进程里所有请求共用
const deps = createBrandDeps()

export async function GET(request: Request) {
  return handleBrandOgRequest(request, deps)
}
