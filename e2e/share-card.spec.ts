// T6-7 验收：浏览器端照片合成。
//  - 任意方向（EXIF 1 到 8）、任意尺寸的照片都输出 1080×1440 PNG，方向正确；
//  - 断网仍可合成；合成期间零网络请求；
//  - 分享面板：加载卡片、放上照片、切回剪影、合成失败回退、保存链接；
//  - 整个过程不向服务端发送任何非 GET 请求（照片不上传）。
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { ReadingRecord } from '../lib/contracts'
import { loadCardFonts } from '../lib/card/fonts'
import { buildCardModel } from '../lib/card/model'
import { renderCard } from '../lib/card/render'
import { loadTheme } from '../lib/card/theme'
import { CARD_HEIGHT, CARD_WIDTH, PHOTO_WINDOW } from '../lib/card/geometry'
import { bundleEntry } from './support/bundle'
import { decodeRaw, jpegWithOrientation, near, pixel, QUADRANT, solidJpeg, type Rgb } from './support/card-photos'
import sharp from 'sharp'

// Playwright 的 ESM 加载器要求 JSON 导入带属性，所以不走 @/fixtures，直接读文件
const record = JSON.parse(readFileSync(path.join(process.cwd(), 'fixtures', 'cat', 'exact', 'record.json'), 'utf8')) as ReadingRecord
const fixture = { id: record.id, record }
let templatePng: Buffer
let composeBundle = ''
let shareBundle = ''

test.beforeAll(async () => {
  const { theme } = await loadTheme('cat')
  const { renderable } = await loadCardFonts()
  const model = buildCardModel({ record: fixture.record, shareUrl: `http://127.0.0.1/cat/r/${fixture.id}`, theme, renderable })
  templatePng = (await renderCard(model, 'card')).png
  ;[composeBundle, shareBundle] = await Promise.all([bundleEntry('e2e/support/compose-entry.ts'), bundleEntry('e2e/support/share-entry.tsx')])
})

/**
 * 挂上测试入口脚本。页面是 Playwright 在同一个域名下拦截返回的空白页，带上线上真实的 CSP 响应头：
 * 这样既跑在真实的内容安全策略下（blob、data 图片、connect-src 限本域），又不会碰到应用页面自己的
 * 水合与跳转，把注入的节点冲掉。
 */
async function openHarness(page: Page, bundle: string) {
  const csp = (await page.request.get('/')).headers()['content-security-policy']
  expect(csp, '首页应带 CSP 响应头').toContain("default-src 'self'")
  await page.route('**/__share-harness', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      headers: { 'content-security-policy': csp },
      body: '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>share harness</title></head><body><div id="share-root"></div></body></html>',
    }),
  )
  await page.goto('/__share-harness')
  await page.addScriptTag({ content: bundle })
}

const B64 = (b: Buffer) => b.toString('base64')

async function compose(page: Page, photo: Buffer, type = 'image/jpeg'): Promise<Buffer> {
  const out = await page.evaluate(([t, p, ty]) => window.composeFromBase64(t, p, ty), [B64(templatePng), B64(photo), type] as const)
  return Buffer.from(out, 'base64')
}

/** 窗口内四个象限中心附近的取样点 */
function windowPoints() {
  const W = PHOTO_WINDOW
  return {
    tl: [W.x + W.width * 0.25, W.y + W.height * 0.25],
    tr: [W.x + W.width * 0.75, W.y + W.height * 0.25],
    bl: [W.x + W.width * 0.25, W.y + W.height * 0.75],
    br: [W.x + W.width * 0.75, W.y + W.height * 0.75],
  } as const
}

test.describe('照片合成（compose.ts）', () => {
  test.beforeEach(async ({ page }) => openHarness(page, composeBundle))

  for (const orientation of [1, 2, 3, 4, 5, 6, 7, 8]) {
    test(`EXIF 方向 ${orientation}：转正后四个象限的颜色与 sharp 自动转正的结果一致`, async ({ page }) => {
      const jpeg = await jpegWithOrientation(800, 400, orientation)
      // 期望值：用 sharp 按 EXIF 转正，再在四个象限中心取色
      const oriented = await decodeRaw(await sharp(jpeg).rotate().png().toBuffer())
      const expected: Record<string, Rgb> = {
        tl: pixel(oriented, oriented.width * 0.25, oriented.height * 0.25),
        tr: pixel(oriented, oriented.width * 0.75, oriented.height * 0.25),
        bl: pixel(oriented, oriented.width * 0.25, oriented.height * 0.75),
        br: pixel(oriented, oriented.width * 0.75, oriented.height * 0.75),
      }
      const composed = await decodeRaw(await compose(page, jpeg))
      expect([composed.width, composed.height]).toEqual([CARD_WIDTH, CARD_HEIGHT])
      for (const [k, [x, y]] of Object.entries(windowPoints())) {
        expect(near(pixel(composed, x, y), expected[k]), `${k} 取到 ${pixel(composed, x, y)}，期望 ${expected[k]}`).toBe(true)
      }
    })
  }

  const sizes: [number, number][] = [[4000, 3000], [3000, 4000], [300, 1200], [1200, 300], [64, 64], [1, 1], [2, 5000]]
  for (const [w, h] of sizes) {
    test(`任意尺寸 ${w}×${h}：输出 1080×1440，窗口铺满照片颜色`, async ({ page }) => {
      const color: Rgb = [200, 110, 30]
      const composed = await decodeRaw(await compose(page, await solidJpeg(w, h, color)))
      expect([composed.width, composed.height]).toEqual([CARD_WIDTH, CARD_HEIGHT])
      for (const [x, y] of Object.values(windowPoints())) expect(near(pixel(composed, x, y), color, 30)).toBe(true)
      // 窗口四角（金边内沿附近）也被照片盖满，没有露出剪影或底色
      const W = PHOTO_WINDOW
      for (const [x, y] of [[W.x + 40, W.y + 40], [W.x + W.width - 40, W.y + 40], [W.x + 40, W.y + W.height - 40], [W.x + W.width - 40, W.y + W.height - 40]]) {
        expect(near(pixel(composed, x, y), color, 30)).toBe(true)
      }
    })
  }

  test('窗口以外的部分与服务端卡片逐像素一致（只动了照片窗口）', async ({ page }) => {
    const composed = await decodeRaw(await compose(page, await solidJpeg(900, 700, [30, 160, 200])))
    const original = await decodeRaw(templatePng)
    const W = PHOTO_WINDOW
    let worst = 0
    for (let y = 0; y < CARD_HEIGHT; y++) {
      for (let x = 0; x < CARD_WIDTH; x++) {
        // 窗口外沿向外留 3px 容差（圆角抗锯齿）
        if (x >= W.x - 3 && x < W.x + W.width + 3 && y >= W.y - 3 && y < W.y + W.height + 3) continue
        const i = (y * CARD_WIDTH + x) * 3
        for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(composed.data[i + c] - original.data[i + c]))
      }
    }
    expect(worst).toBeLessThanOrEqual(2)
  })

  test('合成期间零网络请求，断网也能合成', async ({ page, context }) => {
    const requests: string[] = []
    page.on('request', (r) => requests.push(r.url()))
    await context.setOffline(true)
    const jpeg = await solidJpeg(1600, 1200, [90, 90, 200])
    const composed = await decodeRaw(await compose(page, jpeg))
    expect([composed.width, composed.height]).toEqual([CARD_WIDTH, CARD_HEIGHT])
    expect(requests.filter((u) => !u.startsWith('blob:') && !u.startsWith('data:'))).toEqual([])
  })

  test('无法解码的照片给出可读的错误，不是白屏', async ({ page }) => {
    const err = await page.evaluate(
      async ([t, p]) => {
        try {
          await window.composeFromBase64(t, p, 'image/jpeg')
          return ''
        } catch (e) {
          return (e as Error).message
        }
      },
      [B64(templatePng), B64(Buffer.from('这不是一张图片'))] as const,
    )
    expect(err).toContain('无法解码')
  })
})

test.describe('分享面板（ShareCardPanel）', () => {
  test('加载卡片、放上照片、切回剪影、合成失败回退，全程只有 GET、照片不上传', async ({ page, context }) => {
    const methods: string[] = []
    let cardHits = 0
    await page.route(`**/api/cat/card/${fixture.id}.png`, async (route) => {
      cardHits++
      await route.fulfill({ status: 200, contentType: 'image/png', body: templatePng })
    })
    page.on('request', (r) => {
      if (!r.url().startsWith('blob:') && !r.url().startsWith('data:')) methods.push(`${r.method()} ${new URL(r.url()).pathname}`)
    })

    await openHarness(page, shareBundle)
    await page.evaluate((id) => window.mountShare({ species: 'cat', id, photo: null }), fixture.id)
    const img = page.getByTestId('share-card-image')
    await expect(img).toHaveAttribute('data-composed', 'false')
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1080)
    await expect(page.getByRole('status')).toHaveText('')
    expect(cardHits).toBeGreaterThan(0)

    // 放上照片：先断网，再给照片，合成不需要任何请求
    const before = methods.length
    await context.setOffline(true)
    const photo = await jpegWithOrientation(900, 600, 6)
    await page.evaluate(
      ([id, b64]) => window.updateShare({ species: 'cat', id, photo: window.__photoFromBase64(b64, 'image/jpeg') }),
      [fixture.id, B64(photo)] as const,
    )
    await expect(img).toHaveAttribute('data-composed', 'true')
    expect(await img.getAttribute('src')).toMatch(/^blob:/)
    expect(await img.evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight])).toEqual([CARD_WIDTH, CARD_HEIGHT])
    expect(methods.slice(before)).toEqual([])
    await context.setOffline(false)

    // 保存链接指向合成图，文件名带结果编号
    const save = page.getByRole('link', { name: '保存卡片' })
    expect(await save.getAttribute('href')).toMatch(/^blob:/)
    expect(await save.getAttribute('download')).toBe(`maoxiang-${fixture.id}.png`)
    await expect(page.getByText('不会上传')).toBeVisible()

    // 切回剪影，再切回照片版（不重复合成，直接用上次的结果）
    await page.getByRole('button', { name: '不放照片' }).click()
    await expect(img).toHaveAttribute('data-composed', 'false')
    expect(await img.getAttribute('src')).toBe(`/api/cat/card/${fixture.id}.png`)
    await page.getByRole('button', { name: '放上照片' }).click()
    await expect(img).toHaveAttribute('data-composed', 'true')

    // 一张坏照片：合成失败，提示可读，界面仍是剪影版
    await page.evaluate(
      ([id, b64]) => window.updateShare({ species: 'cat', id, photo: window.__photoFromBase64(b64, 'image/jpeg') }),
      [fixture.id, B64(Buffer.from('not an image'))] as const,
    )
    await expect(page.getByRole('status')).toContainText('照片合成失败')
    await expect(img).toHaveAttribute('data-composed', 'false')

    // 整个过程没有任何非 GET 请求，也没有请求带上照片
    expect(methods.filter((m) => !m.startsWith('GET '))).toEqual([])
  })

  test('服务端卡片加载失败时给出提示，不白屏', async ({ page }) => {
    await page.route('**/api/cat/card/*.png', (route) => route.fulfill({ status: 404, body: '找不到' }))
    await openHarness(page, shareBundle)
    await page.evaluate((id) => window.mountShare({ species: 'cat', id, photo: null }), fixture.id)
    await expect(page.getByRole('alert')).toContainText('暂时生成不了')
  })
})

// 颜色常量留给读者对照：左上红、右上绿、左下蓝、右下黄
void QUADRANT
