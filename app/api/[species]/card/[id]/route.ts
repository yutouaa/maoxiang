// GET /api/[species]/card/[id].png      主卡 1080×1440
// GET /api/[species]/card/[id].og.png   链接预览图 1200×630
// 服务端出的图永远不含宠物照片；含照片的图只在浏览器里合成（components/share）。
import type { NextRequest } from 'next/server'
import { createDeps, handleCardRequest } from '@/lib/card/handler'
import { isContractError } from '@/lib/contracts'
import { getRuntime } from '@/lib/platform/runtime'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// 取数走编排器的 getRecord（与结果页读同一份记录，不含生日、不含照片）。
// 记录不存在、已过期、已删除，或物种不存在，都按「找不到」处理，路由回 404。
// 判断错误用 isContractError，不用 instanceof：生产构建里契约类可能在不同 chunk 各有一份。
const NOT_FOUND_CODES = new Set(['not_found', 'unknown_species'])
const isNotFound = (e: unknown) => isContractError(e) && NOT_FOUND_CODES.has(e.code)

async function loadRecord(species: string, id: string) {
  try {
    return getRuntime().orchestrator.getRecord(species, id)
  } catch (e) {
    if (isNotFound(e)) return null
    throw e
  }
}

// 缓存与限流状态放在模块作用域，同一个进程里所有请求共用
const deps = createDeps({ loadRecord })

// 取数或运行时出错（库忙、配置不对）时，给中文纯文本，不让 Next 的默认英文 500 页漏出去；同时上报（日志，配置了地址时外发）。
function internalError(e: unknown, request: Request): Response {
  try {
    void getRuntime().errors.report(e, { source: 'route', method: request.method, path: new URL(request.url).pathname })
  } catch {
    // 运行时本身起不来：没有可用的日志器
  }
  return new Response('服务出了点问题，请稍后再试。', {
    status: 500,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

export async function GET(request: NextRequest, ctx: { params: Promise<{ species: string; id: string }> }) {
  try {
    return await handleCardRequest(request, await ctx.params, deps)
  } catch (e) {
    return internalError(e, request)
  }
}
