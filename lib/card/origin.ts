// 站点地址：二维码、OG 图的绝对地址都要用它。优先读 SITE_URL；没配就取请求的 Host。
// 只接受 http(s) 与合法主机名，防止 Host 头里夹带别的东西进二维码。
import { resultPath } from '@/lib/contracts'

const HOST_RE = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/i

export function resolveOrigin(headers: { get(name: string): string | null }, env: Record<string, string | undefined> = process.env): string {
  const configured = env.SITE_URL?.trim()
  if (configured) {
    const u = new URL(configured)
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.origin
    throw new Error('SITE_URL 必须是 http 或 https 地址')
  }
  const host = headers.get('x-forwarded-host') ?? headers.get('host') ?? 'localhost:3000'
  const proto = headers.get('x-forwarded-proto') === 'https' ? 'https' : 'http'
  if (!HOST_RE.test(host)) return 'http://localhost:3000'
  return `${proto}://${host}`
}

/** 分享页地址：只带结果编号，不带生日等任何输入。 */
export function shareUrlFor(origin: string, species: string, id: string): string {
  return `${origin}${resultPath(species, id)}`
}
