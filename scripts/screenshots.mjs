// 主流程截图：mock 模式起一份服务，用无头浏览器走一遍「首页、输入、起盘、识别、解读、分享卡」，
// 把截图存到 docs/screenshots/。用来在没有真模型、没有密钥的机器上看整站长什么样，也是 docs/run-local.md 的配图。
//   npm run build
//   npm run docs:screenshots            （生产构建；--mode=dev 则用 dev:mock）
// 照片是脚本现画的纯色图形，不是任何人的猫；生日是固定的测试值。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import sharp from 'sharp'
import { startServer } from './lib/server.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'docs', 'screenshots')
const opt = Object.fromEntries(process.argv.slice(2).map((a) => (/^--([^=]+)=(.*)$/.exec(a) ?? []).slice(1, 3)))
const mode = opt.mode ?? 'start'
const port = Number(opt.port ?? 3300)

/** 一张看起来像「猫的正脸」的示意图：暖色底、圆脸、两只尖耳朵、两只眼睛 */
async function placeholderPhoto() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200">
    <rect width="1600" height="1200" fill="#c79a5e"/>
    <polygon points="560,330 610,130 740,260" fill="#e8c08a"/><polygon points="1040,330 990,130 860,260" fill="#e8c08a"/>
    <circle cx="800" cy="600" r="360" fill="#f2d9b0"/>
    <ellipse cx="680" cy="540" rx="42" ry="50" fill="#2a2a2a"/><ellipse cx="920" cy="540" rx="42" ry="50" fill="#2a2a2a"/>
    <polygon points="775,640 825,640 800,675" fill="#c98b7a"/>
  </svg>`
  return sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer()
}

fs.mkdirSync(OUT, { recursive: true })
const server = startServer({ mode, port })
let browser
try {
  await server.ready()
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--no-sandbox'] })
  const shot = async (page, name) => {
    await page.waitForTimeout(800) // 等页面的入场动画走完，免得截到半透明的标题
    const file = path.join(OUT, `${name}.jpg`)
    await page.screenshot({ path: file, fullPage: true, type: 'jpeg', quality: 80 })
    console.log(`  ✓ ${path.relative(ROOT, file)}  (${Math.round(fs.statSync(file).size / 1024)} KB)`)
  }

  const photo = await placeholderPhoto()
  for (const [label, viewport] of [
    ['desktop', { width: 1280, height: 900 }],
    ['mobile', { width: 390, height: 844 }],
  ]) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: 'zh-CN' })
    const page = await ctx.newPage()
    const external = []
    page.on('request', (r) => {
      const u = r.url()
      if (!u.startsWith('data:') && !u.startsWith('blob:') && new URL(u).origin !== server.base) external.push(u)
    })

    await page.goto(`${server.base}/`, { waitUntil: 'networkidle' })
    await shot(page, `${label}-01-home`)

    await page.goto(`${server.base}/cat`, { waitUntil: 'networkidle' })
    await page.getByLabel('猫名').fill('雪团')
    await page.getByText('母', { exact: true }).click()
    await page.getByLabel('出生日期：年').selectOption('2022')
    await page.getByLabel('出生日期：月').selectOption('3')
    await page.getByLabel('出生日期：日').selectOption('18')
    await page.getByTestId('photo-input').setInputFiles({ name: 'cat.jpg', mimeType: 'image/jpeg', buffer: photo })
    await page.getByText('照片已备好').waitFor()
    await shot(page, `${label}-02-input`)

    await page.getByRole('button', { name: '起盘 · 立三柱' }).click()
    await page.waitForURL(/\/cat\/r\/[A-Za-z0-9_-]+$/)
    const main = page.locator('main')
    await main.locator('#features').getByTestId('feature-status').filter({ hasNotText: '正在识别' }).waitFor({ timeout: 20_000 })
    await shot(page, `${label}-03-chart-and-features`)

    await main.getByRole('button', { name: '生成解读' }).click()
    await main.getByTestId('generated-by').waitFor({ timeout: 30_000 })
    // 解读完成后出现分享位；输入页放过照片，所以分享卡会在浏览器里合成带照片的版本
    await page.locator('[data-testid="share-card-image"][data-composed="true"]').waitFor({ timeout: 20_000 })
    await shot(page, `${label}-04-reading`)
    await page.waitForTimeout(500)
    const sharePng = path.join(OUT, `${label}-05-share-panel.jpg`)
    await page.locator('#share').screenshot({ path: sharePng, type: 'jpeg', quality: 80 })
    console.log(`  ✓ ${path.relative(ROOT, sharePng)}  (${Math.round(fs.statSync(sharePng).size / 1024)} KB)`)

    if (label === 'desktop') {
      // 分享卡：服务端出的图，就是用户保存、转发的那张（放照片是浏览器端的事，见 docs/card-compose.md）
      const id = page.url().split('/').pop()
      const png = await fetch(`${server.base}/api/cat/card/${id}.png`).then((r) => r.arrayBuffer())
      fs.writeFileSync(path.join(OUT, 'share-card.png'), Buffer.from(png))
      const og = await fetch(`${server.base}/api/cat/card/${id}.og.png`).then((r) => r.arrayBuffer())
      fs.writeFileSync(path.join(OUT, 'share-card-og.png'), Buffer.from(og))
      console.log('  ✓ docs/screenshots/share-card.png、share-card-og.png')
      // 浏览器里合成的带照片版：页面的 CSP 不让 fetch(blob:)，所以把图画到画布上再导出
      const dataUrl = await page.evaluate(() => {
        const img = document.querySelector('[data-testid="share-card-image"]')
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        canvas.getContext('2d').drawImage(img, 0, 0)
        return canvas.toDataURL('image/png')
      })
      fs.writeFileSync(path.join(OUT, 'share-card-with-photo.png'), Buffer.from(dataUrl.split(',')[1], 'base64'))
      console.log('  ✓ docs/screenshots/share-card-with-photo.png')
    }
    if (external.length) throw new Error(`页面请求了外域：${external.join('、')}`)
    await ctx.close()
  }
  console.log('[screenshots] 完成')
} catch (e) {
  console.error(`[screenshots] ${e instanceof Error ? e.message : e}`)
  console.error('---- 服务输出（末尾）----\n' + server.output())
  process.exitCode = 1
} finally {
  await browser?.close()
  server.stop()
}
