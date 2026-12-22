// 分享卡与品牌图的底图，用 public/art 里的山水（shanshui.mjs 画的）加几层渐变拼成，不含第三方素材。
//   node scripts/art/card.mjs        重拼并写到 lib/card/art/（产物进仓库，日常构建不需要跑）
// 出图的库不能叠半透明的大图又快又小，所以先拼成不透明的 JPEG，服务端直接贴。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const ART = path.join(ROOT, 'public', 'art')
const OUT = path.join(ROOT, 'lib', 'card', 'art')

const PAPER = '#f4f0df'
const DEEP = '#08332e'

const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`)

/** 纸色的天，中间透一点暖光 */
const sky = (w, h, cy) =>
  svg(w, h, `<defs><radialGradient id="g" cx="50%" cy="${cy}" r="62%"><stop offset="0" stop-color="#f6e7bd"/><stop offset="1" stop-color="#f6e7bd" stop-opacity="0"/></radialGradient></defs>
  <rect width="${w}" height="${h}" fill="${PAPER}"/><rect width="${w}" height="${h}" fill="url(#g)"/>`)

/** 一轮红日 */
const sun = (cx, cy, r) =>
  `<defs><radialGradient id="s" cx="38%" cy="32%" r="75%"><stop offset="0" stop-color="#cf5a3f"/><stop offset="1" stop-color="#a8372a"/></radialGradient></defs><circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#s)"/>`

async function save(image, file, quality) {
  fs.mkdirSync(OUT, { recursive: true })
  const dest = path.join(OUT, file)
  await image.jpeg({ quality, mozjpeg: true, chromaSubsampling: '4:4:4' }).toFile(dest)
  console.log(`[art] ${file}  ${(fs.statSync(dest).size / 1024).toFixed(0)} KB`)
}

/** 主卡 1080×1440：上半是天和两侧的山，照片窗口挡住中间；880 以下是平的深青，放字 */
async function card() {
  const W = 1080, H = 1440, top = 150, h = 790
  const hills = await sharp(path.join(ART, 'shanshui-tall.webp')).resize(W, h, { fit: 'fill' }).png().toBuffer()
  const flat = top + h - 2
  await save(
    sharp(sky(W, H, '30%')).composite([
      { input: svg(W, H, sun(130, 318, 40)), left: 0, top: 0 },
      { input: hills, left: 0, top },
      { input: svg(W, H, `<rect y="${flat}" width="${W}" height="${H - flat}" fill="${DEEP}"/>`), left: 0, top: 0 },
    ]),
    'card-bg.jpg',
    86,
  )
}

/** 照片窗口里没放照片时的画：青瓷色的天、一轮淡金的月、近处一道坡，剪影坐在坡上 */
async function scene() {
  const W = 640, H = 600
  const hills = await sharp(path.join(ART, 'shanshui-wide.webp')).extract({ left: 1560, top: 90, width: 640, height: 640 }).resize(W, H, { fit: 'fill' }).png().toBuffer()
  await save(
    sharp(
      svg(W, H, `<defs><linearGradient id="a" x2="0" y2="1"><stop offset="0" stop-color="#a9c4b4"/><stop offset="0.75" stop-color="#d9dfc6"/></linearGradient>
      <radialGradient id="m" cx="45%" cy="38%" r="65%"><stop offset="0" stop-color="#fdf3cf"/><stop offset="1" stop-color="#eed38c"/></radialGradient>
      <radialGradient id="h"><stop offset="0.6" stop-color="#fbeebf" stop-opacity="0.75"/><stop offset="1" stop-color="#fbeebf" stop-opacity="0"/></radialGradient></defs>
      <rect width="${W}" height="${H}" fill="url(#a)"/><circle cx="320" cy="262" r="290" fill="url(#h)"/><circle cx="320" cy="262" r="206" fill="url(#m)"/>`),
    ).composite([
      { input: await sharp(hills).composite([{ input: svg(W, H, `<rect width="${W}" height="${H}" fill="#fff" fill-opacity="0.5"/>`), blend: 'dest-in' }]).png().toBuffer(), left: 0, top: 130 },
      {
        input: svg(W, H, `<defs><linearGradient id="b" x2="0" y2="1"><stop offset="0" stop-color="#1d5c51"/><stop offset="1" stop-color="${DEEP}"/></linearGradient></defs>
        <path d="M0 520C120 486 240 474 340 478C450 482 560 500 640 528V600H0Z" fill="url(#b)"/><path d="M0 520C120 486 240 474 340 478C450 482 560 500 640 528" fill="none" stroke="#e2bd62" stroke-width="3"/>`),
        left: 0,
        top: 0,
      },
    ]).extract({ left: 0, top: 0, width: W, height: H }),
    'card-scene.jpg',
    88,
  )
}

/** 品牌图 1200×630：和首页首屏同一张山水 */
async function brand() {
  const W = 1200, H = 630, h = 400
  const hills = await sharp(path.join(ART, 'shanshui-wide.webp')).resize(W, h, { fit: 'fill' }).png().toBuffer()
  await save(
    sharp(sky(W, H, '40%')).composite([
      { input: svg(W, H, sun(206, 214, 40)), left: 0, top: 0 },
      { input: hills, left: 0, top: H - h },
    ]),
    'brand-bg.jpg',
    88,
  )
}

await Promise.all([card(), scene(), brand()])
