// POST /api/[species]/hepan/card  { mode, pets: [{ id, socialSide?, answers? }] } → 合盘图或座次图 PNG。
// 只读已有记录，不落库、不调模型；照片只在浏览器里合成（components/hepan），这里永远拿不到。
import type { NextRequest } from 'next/server'
import { handleHepanRequest, hepanLimits, type HepanDeps } from '@/lib/hepan/handler'
import { loadHepan } from '@/lib/hepan/load'
import { handle } from '@/lib/platform/route'

export const runtime = 'nodejs'

// 限流与渲染排队放在模块作用域，同一个进程里所有请求共用
const limits = hepanLimits()

export async function POST(request: NextRequest, ctx: { params: Promise<{ species: string }> }) {
  return handle(request, async (rt) => {
    const deps: HepanDeps = {
      ...limits,
      loadHepan,
      getRecord: (species, id) => rt.orchestrator.getRecord(species, id),
      now: () => rt.clock.now(),
    }
    return handleHepanRequest(request, (await ctx.params).species, deps)
  })
}
