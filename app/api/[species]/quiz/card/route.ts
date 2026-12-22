// POST /api/[species]/quiz/card  { name?, answers } → 认定书 PNG。
// 不落库、不调模型；照片只在浏览器里合成（components/quiz），这里永远拿不到。
import type { NextRequest } from 'next/server'
import { certificateLimits, handleCertificateRequest, type CertificateDeps } from '@/lib/quiz/certificate-handler'
import { quizRequiresLogin } from '@/lib/quiz/config'
import { loadQuiz } from '@/lib/quiz/load'
import { handle } from '@/lib/platform/route'
import { createContentSafety, extraWordsFromEnv } from '@/lib/platform/safety'

export const runtime = 'nodejs'

// 限流与渲染排队放在模块作用域，同一个进程里所有请求共用
const limits = certificateLimits()

export async function POST(request: NextRequest, ctx: { params: Promise<{ species: string }> }) {
  return handle(request, async (rt) => {
    const deps: CertificateDeps = {
      ...limits,
      loadQuiz,
      safety: createContentSafety({ extraWords: extraWordsFromEnv() }),
      requireLogin: quizRequiresLogin(),
      isSignedIn: (headers) => !rt.auth.enabled || rt.auth.getSession(headers).then((s) => s !== null),
      now: () => rt.clock.now(),
    }
    return handleCertificateRequest(request, (await ctx.params).species, deps)
  })
}
