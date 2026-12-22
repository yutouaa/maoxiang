import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// 照片规则：照片只在浏览器里读和画，不上传、不保存、不进日志。
// 这里静态扫描合成相关的源码，里面不许出现任何网络调用、存储或日志。
const FILES = ['lib/card/compose.ts', 'lib/card/scene.ts', 'lib/card/geometry.ts']
const SHARE_DIR = path.join(process.cwd(), 'components', 'share')
const FORBIDDEN = [
  /\bfetch\s*\(/,
  /\bXMLHttpRequest\b/,
  /\bsendBeacon\b/,
  /\bWebSocket\b/,
  /\bEventSource\b/,
  /\bFormData\b/,
  /\blocalStorage\b/,
  /\bsessionStorage\b/,
  /\bindexedDB\b/,
  /\bcaches\./,
  /\bconsole\./,
]

function stripComments(src: string) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

describe('照片合成守卫（静态扫描）', () => {
  const files = [...FILES]
  if (fs.existsSync(SHARE_DIR)) for (const f of fs.readdirSync(SHARE_DIR)) if (/\.(ts|tsx)$/.test(f)) files.push(path.join('components', 'share', f))
  for (const f of files) {
    it(`${f.split(path.sep).join('/')} 没有网络、存储、日志调用`, () => {
      const src = stripComments(fs.readFileSync(path.join(process.cwd(), f), 'utf8'))
      for (const re of FORBIDDEN) expect(src, `${f} 里出现了 ${re}`).not.toMatch(re)
    })
  }
})
