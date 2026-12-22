import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// 照片规则：抠图全程在浏览器里，照片和抠出的图都不发给任何地方、不进日志。
// 静态扫描模块源码和推理线程：不许出现网络调用和日志。（线程经由运行时按固定地址读本站的模型。）
const DIR = path.join(process.cwd(), 'components', 'pet-cutout')
const FILES = [...fs.readdirSync(DIR).map((f) => path.join(DIR, f)), path.join(process.cwd(), 'public', 'pet-cutout', 'v1', 'worker.js')]
const FORBIDDEN = [/\bfetch\s*\(/, /\bXMLHttpRequest\b/, /\bsendBeacon\b/, /\bWebSocket\b/, /\bEventSource\b/, /\bFormData\b/, /\bconsole\./]

const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

describe('抠图模块守卫（静态扫描）', () => {
  it.each(FILES.map((f) => [path.relative(process.cwd(), f).split(path.sep).join('/'), f]))('%s 没有网络和日志调用', (_name, file) => {
    const src = stripComments(fs.readFileSync(file, 'utf8'))
    for (const re of FORBIDDEN) expect(src).not.toMatch(re)
  })
})
