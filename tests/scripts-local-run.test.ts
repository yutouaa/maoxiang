import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { nodeVersionProblem, portFromArgs } from '../scripts/dev-mock.mjs'
import { checkEnv, envNamesIn, exampleNames } from '../scripts/check-env-example.mjs'

describe('dev:mock 启动器', () => {
  it('Node 版本与 engines 一致：22.13 起、不到 23', () => {
    expect(nodeVersionProblem('22.13.0')).toBeNull()
    expect(nodeVersionProblem('22.23.5')).toBeNull()
    expect(nodeVersionProblem('22.12.9')).toMatch(/22\.13/)
    expect(nodeVersionProblem('20.18.0')).toMatch(/Node 22/)
    expect(nodeVersionProblem('24.0.0')).toMatch(/Node 22/)
  })

  it('从命令行参数里取端口', () => {
    expect(portFromArgs(['-p', '3100'])).toBe(3100)
    expect(portFromArgs(['--port', '3200'])).toBe(3200)
    expect(portFromArgs(['--port=3300'])).toBe(3300)
    expect(portFromArgs([])).toBe(Number(process.env.PORT) || 3000)
  })
})

describe('.env.example 一致性检查', () => {
  it('能认出 process.env.X、env.X、env[\'X\'] 三种写法，忽略注释', () => {
    const src = `
      const a = process.env.LLM_MODEL
      const b = env.SITE_URL
      const c = process.env['VISION_MODEL']
      // process.env.IN_COMMENT
      /* env.IN_BLOCK */
    `
    expect([...envNamesIn(src)].sort()).toEqual(['LLM_MODEL', 'SITE_URL', 'VISION_MODEL'])
  })

  it('.env.example 里被注释掉的示例行也算已登记', () => {
    const text = 'MODEL_MODE=mock\n# VISION_MODEL=\n# 这是说明 FOO=bar 不是变量行\n'
    expect([...exampleNames(text)].sort()).toEqual(['MODEL_MODE', 'VISION_MODEL'])
  })

  it('读了但没登记的变量报缺失；开发开关不要求登记', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'env-check-'))
    try {
      fs.mkdirSync(path.join(root, 'lib'))
      fs.writeFileSync(path.join(root, 'lib', 'a.ts'), 'export const x = process.env.NEW_THING\nexport const y = process.env.NODE_ENV\n')
      fs.writeFileSync(path.join(root, '.env.example'), 'OLD_THING=1\n')
      const r = checkEnv(root)
      expect(r.missing).toEqual([{ name: 'NEW_THING', file: 'lib/a.ts' }])
      expect(r.unused).toEqual(['OLD_THING'])
      expect(r.strict).toBe(false)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('仓库当前的 .env.example 与代码一致', () => {
    const r = checkEnv()
    expect(r.missing).toEqual([])
    if (r.strict) expect(r.unused).toEqual([])
  })
})
