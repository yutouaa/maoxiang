// 分享卡与品牌图的底图：用 public/art 里的画卷、红绫、织锦，和 species/<id>/portraits.json 登记的照片拼成。
//   node scripts/art/card.mjs        重拼（产物进仓库，日常构建不需要跑；换了画、照片或配色才要重跑）
// 产物：lib/card/art/ 下的 {card,og,brand,cert,seats}-bg.jpg 与 card-scene.jpg（没有照片的物种用）、public/art/card-scene.webp（浏览器里合成用），
// 以及 species/<id>/assets/card/<毛色分组>.jpg。
// 出图的库叠不动半透明的大图，所以先拼成不透明的 JPEG，服务端直接贴。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const at = (...p) => path.join(ROOT, ...p)
const ART = at('public', 'art')

// 与 app/theme.css 的 --color-ink、--silk、--brocade-line、--brocade-edge 相同
const PAGE = '#f7eee9'
const SILK = '#eedcd1'
const LINE = '#d9b26a'
const EDGE = '#6d1420'

/** 画卷 2720×1395 */
const SCROLL = path.join(ART, 'scroll-wide.webp')

const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`)

async function save(image, dest, quality) {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  await image.jpeg({ quality, mozjpeg: true }).toFile(dest)
  console.log(`[art] ${path.relative(ROOT, dest)}  ${(fs.statSync(dest).size / 1024).toFixed(0)} KB`)
}

/** 画卷的一段，缩放到指定宽高 */
const crop = (left, top, width, height, w, h) => sharp(SCROLL).extract({ left, top, width, height }).resize(w, h).png().toBuffer()

/** 一条织锦，上下各一道金线 */
async function brocade(width, height) {
  const strip = height - 6
  const unit = await sharp(path.join(ART, 'brocade.webp')).resize({ height: strip }).png().toBuffer()
  const { width: step } = await sharp(unit).metadata()
  const tiles = Array.from({ length: Math.ceil(width / step) }, (_, i) => ({ input: unit, left: i * step, top: 3 }))
  const strips = await sharp({ create: { width: Math.ceil(width / step) * step, height, channels: 3, background: EDGE } }).composite(tiles).png().toBuffer()
  return sharp(await sharp(strips).extract({ left: 0, top: 0, width, height }).png().toBuffer())
    .composite([{ input: svg(width, height, `<path d="M0 .75H${width}M0 ${height - 0.75}H${width}" stroke="${LINE}" stroke-width="1.5"/>`) }])
    .png()
    .toBuffer()
}

const damask = (w, h) => sharp(path.join(ART, 'damask.webp')).resize(w, h, { fit: 'cover', position: 'top' }).blur(0.7).png().toBuffer()

/** 从上往下由页面底色淡进画里 */
const fade = (w, h, solid, end) =>
  svg(w, h, `<defs><linearGradient id="f" x2="0" y2="1"><stop offset="${solid}" stop-color="${PAGE}"/><stop offset="${end}" stop-color="${PAGE}" stop-opacity="0"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#f)"/>`)

/** 主卡 1080×1440：上半绢地花卉，照片窗口挡住中间；884 以下是红绫，放字 */
async function card() {
  const W = 1080, H = 1440, split = 860, band = 24
  await save(
    sharp({ create: { width: W, height: H, channels: 3, background: PAGE } }).composite([
      { input: await crop(1090, 370, 1287, 1025, W, split), left: 0, top: 0 },
      { input: fade(W, split, 0.12, 0.5), left: 0, top: 0 },
      { input: await damask(W, H - split - band), left: 0, top: split + band },
      { input: await brocade(W, band), left: 0, top: split },
    ]),
    at('lib', 'card', 'art', 'card-bg.jpg'),
    84,
  )
}

/**
 * 认定书与合盘图的底 1080×1440：上半绢地花卉（照片在浏览器里贴上去），split 以下是红绫，放字。
 * 花卷略虚一点、蒙一层浅色，贴上去的照片才不显得生硬。split 与 lib/card/geometry.ts 里各场景的 panelTop 一致。
 */
async function scroll(split, name) {
  const W = 1080, H = 1440, band = 40, top = 190, height = 860
  const painting = await sharp(SCROLL).resize({ height }).png().toBuffer()
  const art = await sharp(painting).extract({ left: 500, top: 0, width: W, height: split - top }).blur(2).png().toBuffer()
  const veil = svg(W, split - top, `<defs><linearGradient id="f" x1="0" y1="40" x2="0" y2="300" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${PAGE}"/><stop offset=".5" stop-color="${PAGE}" stop-opacity=".5"/><stop offset="1" stop-color="${PAGE}" stop-opacity="0"/></linearGradient></defs><rect width="${W}" height="${split - top}" fill="url(#f)"/><rect width="${W}" height="${split - top}" fill="${PAGE}" fill-opacity=".06"/>`)
  await save(
    sharp({ create: { width: W, height: H, channels: 3, background: PAGE } }).composite([
      { input: art, left: 0, top },
      { input: veil, left: 0, top },
      { input: await damask(W, H - split - band), left: 0, top: split + band },
      { input: await brocade(W, band), left: 0, top: split },
    ]),
    at('lib', 'card', 'art', name),
    86,
  )
}

/** 品牌图 1200×630：和首页首屏同一段画，不放任何物种的照片 */
async function brand() {
  const W = 1200, H = 630, band = 26
  const h = Math.round((W * 1395) / 2720)
  await save(
    sharp({ create: { width: W, height: H, channels: 3, background: PAGE } }).composite([
      { input: await sharp(SCROLL).resize(W, h).png().toBuffer(), left: 0, top: H - band - h },
      // 左边放字：石子、草叶淡到看不见，只留绢色
      { input: svg(W, H, `<defs><linearGradient id="l"><stop offset=".12" stop-color="#f2e5dc"/><stop offset=".34" stop-color="#f2e5dc" stop-opacity=".86"/><stop offset=".6" stop-color="#f2e5dc" stop-opacity="0"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#l)"/>`), left: 0, top: 0 },
      { input: await brocade(W, band), left: 0, top: H - band },
    ]),
    at('lib', 'card', 'art', 'brand-bg.jpg'),
    86,
  )
}

/** 结果页的链接预览图 1200×630：整张红绫 */
async function og() {
  await save(sharp(await damask(1200, 630)), at('lib', 'card', 'art', 'og-bg.jpg'), 84)
}

/** 照片窗口里没放照片时的画（640×600）：花丛前坐着这一毛色的那一位，按底边对齐，脚前几丛草 */
const SCENE = { W: 640, H: 600 }

async function sceneBack() {
  const { W, H } = SCENE
  const veil = svg(W, H, `<defs><radialGradient id="v" cx="50%" cy="62%" r="60%"><stop offset="0" stop-color="${SILK}" stop-opacity=".62"/><stop offset="1" stop-color="${SILK}" stop-opacity="0"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#v)"/>`)
  return sharp(await crop(1500, 480, 976, 915, W, H)).modulate({ saturation: 0.92 }).composite([{ input: veil }]).png().toBuffer()
}

async function scenes(species, back) {
  const { coats, photos } = JSON.parse(fs.readFileSync(at('species', species, 'portraits.json'), 'utf8'))
  const { W, H } = SCENE
  await Promise.all(
    Object.entries(coats).map(async ([group, id]) => {
      const { src, edge } = photos[id]
      const pet = await sharp(at('public', src)).resize({ width: edge ? 600 : 560, height: 520, fit: 'inside' }).modulate({ saturation: 0.92 }).png().toBuffer()
      const m = await sharp(pet).metadata()
      const left = edge === 'left' ? 0 : edge === 'right' ? W - m.width : Math.round((W - m.width) / 2)
      const plants = await sharp(path.join(ART, 'foreground-v2.webp')).resize({ width: 700 }).extract({ left: 30, top: 0, width: W, height: 195 }).png().toBuffer()
      const layers = [{ input: pet, left, top: H - m.height }]
      if (!edge) layers.push({ input: plants, left: 0, top: H - 195 })
      await save(sharp(back).composite(layers), at('species', species, 'assets', 'card', `${group}.jpg`), 84)
    }),
  )
}

const withPortraits = fs.readdirSync(at('species')).filter((id) => fs.existsSync(at('species', id, 'portraits.json')))
const back = await sceneBack()
// 浏览器里把用户自家的那只放进同一张画（lib/card/scene.ts），所以站内也要一份
await sharp(back).webp({ quality: 82 }).toFile(path.join(ART, 'card-scene.webp'))
await Promise.all([card(), og(), brand(), scroll(980, 'cert-bg.jpg'), scroll(800, 'seats-bg.jpg'), save(sharp(back), at('lib', 'card', 'art', 'card-scene.jpg'), 84), ...withPortraits.map((id) => scenes(id, back))])
