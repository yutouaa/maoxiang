// 站点用的青绿山水画面，全部由本脚本从噪声算出来，不含任何第三方素材。
//   node scripts/art/shanshui.mjs        重画并写到 public/art/（产物进仓库，日常构建不需要跑）
// 天空是透明的，页面底色（米黄纸）直接透上来；最下沿收到页面的深青色，和下一个色块接得上。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'art')

// ---- 噪声 ----
function hash(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}
const smooth = (t) => t * t * (3 - 2 * t)
function noise2(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y)
  const xf = smooth(x - xi), yf = smooth(y - yi)
  const a = hash(xi, yi, seed), b = hash(xi + 1, yi, seed), c = hash(xi, yi + 1, seed), d = hash(xi + 1, yi + 1, seed)
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf
}
function fbm(x, y, seed, octaves = 4) {
  let v = 0, amp = 0.5, f = 1
  for (let i = 0; i < octaves; i++) {
    v += amp * noise2(x * f, y * f, seed + i * 17)
    amp *= 0.5
    f *= 2.03
  }
  return v / (1 - 0.5 ** octaves)
}
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v)
const step = (a, b, v) => smooth(clamp((v - a) / (b - a)))
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

// ---- 画布（非预乘 RGBA，浮点） ----
function canvas(w, h) {
  return { w, h, px: new Float32Array(w * h * 4) }
}
/** 把一个像素叠到画布上（source-over） */
function put(c, x, y, color, alpha) {
  if (alpha <= 0.003 || x < 0 || y < 0 || x >= c.w || y >= c.h) return
  const i = (y * c.w + x) * 4
  const p = c.px
  const a0 = p[i + 3]
  const a = alpha + a0 * (1 - alpha)
  for (let k = 0; k < 3; k++) p[i + k] = (color[k] * alpha + p[i + k] * a0 * (1 - alpha)) / a
  p[i + 3] = a
}
function dot(c, cx, cy, r, color, alpha) {
  for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++)
    for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
      put(c, x, y, color, alpha * (1 - step(r - 0.6, r + 0.6, d)))
    }
}

// ---- 山脊 ----
/** 一层山的轮廓线：若干座峰（高斯形）叠在缓坡上，再加细碎的起伏 */
function ridge(width, { base, peaks, rough, seed }) {
  const ys = new Float32Array(width)
  for (let x = 0; x < width; x++) {
    const u = x / width
    let lift = 0
    // 横向扭一扭坐标：两坡不对称，才像山，不像圆锥
    const uw = u + (fbm(u * 7, 9.5, seed + 5, 3) - 0.5) * 0.055
    for (const [cx, height, spread] of peaks) {
      const side = hash(Math.round(cx * 1000), 3, seed) > 0.5 ? 1 : -1
      const d = Math.abs(uw - cx) / (spread * ((uw - cx) * side > 0 ? 1.35 : 0.8))
      // 指数 1.35：峰顶收得住，坡脚拖得开；多座峰取平滑最大值
      const v = height * Math.exp(-(d ** 1.35))
      lift = Math.max(lift, v) + 0.22 * Math.min(lift, v)
    }
    // 山肩：越高的地方起伏越大
    const crag = (fbm(u * 26, 4.5, seed + 9, 4) - 0.5) * lift * 0.34
    const wobble = crag + (fbm(u * 9, 0.5, seed, 5) - 0.5) * rough + (fbm(u * 70, 2.5, seed + 3, 3) - 0.5) * rough * 0.2
    ys[x] = base - lift - wobble
  }
  return ys
}

/** 一层山：水色从脊线向下由浓到淡，可带脊线描金、金色皴线与金屑 */
function paintLayer(c, H, L) {
  const { w, h } = c
  const ys = ridge(w, { base: L.base * H, peaks: L.peaks.map(([x, a, s]) => [x, a * H, s]), rough: L.rough * H, seed: L.seed })
  const top = rgb(L.top), bottom = rgb(L.bottom), gold = rgb('#e2bd62'), goldLight = rgb('#f6dfa0')
  const fade = L.fade * H
  for (let x = 0; x < w; x++) {
    const y0 = ys[x]
    const slope = Math.abs((ys[Math.min(w - 1, x + 3)] - ys[Math.max(0, x - 3)]) / 6)
    for (let y = Math.max(0, Math.floor(y0 - 2)); y < h; y++) {
      const d = y - y0
      const edge = step(-0.8, 1.2, d)
      if (edge <= 0) continue
      const t = clamp(d / fade)
      // 晕染：大块的浓淡加一层细颗粒
      const wash = fbm(x / 190, y / 70, L.seed + 40, 4) - 0.5
      const grain = noise2(x / 1.7, y / 1.7, L.seed + 90) - 0.5
      let color = mix(top, bottom, smooth(t))
      color = color.map((v) => v + wash * L.washAmp + grain * 9)
      // 水彩积色：贴着脊线的一窄条更浓
      const pool = Math.exp(-d / (H * 0.012))
      color = mix(color, rgb(L.pool), pool * 0.55)
      let alpha = edge * (L.alpha - (L.alpha - L.alphaBottom) * smooth(t))
      alpha *= 1 + wash * 0.25
      put(c, x, y, color, clamp(alpha))
    }
    // 脊线描金：粗细随噪声变，有的地方断开
    if (L.goldEdge) {
      const k = fbm(x / 130, 7, L.seed + 11, 3)
      const thick = clamp((k - 0.34) * 5) * L.goldEdge * (H / 960) * (1.15 - clamp(slope))
      if (thick > 0.15) {
        for (let y = Math.floor(y0 - 2); y <= y0 + thick + 2; y++) {
          const d = y + 0.5 - y0
          const a = step(-0.9, 0.1, d) * (1 - step(thick - 0.6, thick + 0.8, d))
          put(c, x, y, noise2(x / 6, y / 3, L.seed) > 0.62 ? goldLight : gold, a * 0.95)
        }
      }
    }
    // 皴线：脊线下面几道若有若无的金丝
    for (let n = 0; n < (L.veins ?? 0); n++) {
      const off = H * (0.022 + n * 0.028) + (fbm(x / 210, n * 3.1, L.seed + 60 + n, 4) - 0.5) * H * 0.07
      const strength = step(0.52, 0.72, fbm(x / 150, n * 5.3, L.seed + 70 + n, 3))
      if (strength <= 0) continue
      const yy = y0 + off
      for (let y = Math.floor(yy - 2); y <= yy + 2; y++) {
        const d = Math.abs(y + 0.5 - yy)
        put(c, x, y, gold, strength * (1 - step(0.2, 1.3, d)) * (0.75 - n * 0.16))
      }
    }
  }
  // 金屑：成团地撒在脊线下方
  const count = Math.round((L.flecks ?? 0) * w)
  for (let i = 0; i < count; i++) {
    const x = hash(i, 1, L.seed) * w
    const cluster = fbm(x / 120, 3, L.seed + 80, 3)
    if (cluster < 0.5) continue
    const depth = hash(i, 2, L.seed) ** 2.4 * H * 0.11
    const y = ys[Math.floor(x)] + 4 + depth
    const r = 0.45 + hash(i, 3, L.seed) ** 4 * 2.2
    dot(c, x, y, r * (H / 960), hash(i, 4, L.seed) > 0.75 ? goldLight : gold, 0.35 + hash(i, 5, L.seed) * 0.6)
  }
  return ys
}

/** 一株远松：斜出的干，几片平顶的云状针叶。点在指定山脊上 */
function pine(c, x, y, size, seed, color) {
  const lean = (hash(seed, 1, 5) - 0.5) * 0.55
  const bend = (hash(seed, 2, 5) - 0.5) * 0.5
  const trunk = (t) => x + lean * t + Math.sin((t / size) * 2.6) * bend * size * 0.22
  for (let t = 0; t <= size * 0.94; t += 0.5) dot(c, trunk(t), y - t, 0.7 + size * 0.026 * (1 - t / size), color, 0.95)
  for (let k = 0; k < 4; k++) {
    const h = size * (0.46 + k * 0.165)
    const side = k === 3 ? 0 : (k + seed) % 2 ? 1 : -1
    const rw = size * (0.36 - k * 0.045) * (0.85 + hash(seed, k, 9) * 0.35)
    const cx = trunk(h) + side * rw * 0.62
    for (let t = 0; t <= 1; t += 0.02) dot(c, trunk(h - size * 0.05) + (cx - trunk(h - size * 0.05)) * t, y - h + size * 0.05 * (1 - t), 0.8, color, 0.9)
    for (let n = 0; n < rw * 9; n++) {
      const u = hash(n, k, seed) * 2 - 1
      const dome = Math.sqrt(1 - u * u) * size * 0.085
      dot(c, cx + u * rw, y - h - hash(n, k + 7, seed) * dome, size * 0.011 + 0.55, color, 0.72)
    }
  }
}

/** 一抹横云（用纸色盖上去） */
function mist(c, H, { y, thick, seed, alpha }) {
  const paper = rgb('#f4f0df')
  const cy = y * H, th = thick * H
  for (let yy = Math.floor(cy - th * 1.6); yy <= cy + th * 1.6; yy++) {
    for (let x = 0; x < c.w; x++) {
      const band = Math.exp(-(((yy - cy) / th) ** 2))
      const n = fbm(x / 260, yy / 26, seed, 4)
      const a = band * step(0.34, 0.72, n) * alpha
      if (a <= 0.003 || yy < 0 || yy >= c.h) continue
      const i = (yy * c.w + x) * 4
      if (c.px[i + 3] <= 0.01) continue // 只罩在山上，天空保持透明
      put(c, x, yy, paper, a)
    }
  }
}

async function save(c, file, quality = 80) {
  const buf = Buffer.alloc(c.w * c.h * 4)
  for (let i = 0; i < c.px.length; i += 4) {
    buf[i] = clamp(c.px[i], 0, 255)
    buf[i + 1] = clamp(c.px[i + 1], 0, 255)
    buf[i + 2] = clamp(c.px[i + 2], 0, 255)
    buf[i + 3] = clamp(c.px[i + 3] * 255, 0, 255)
  }
  fs.mkdirSync(OUT, { recursive: true })
  const dest = path.join(OUT, file)
  await sharp(buf, { raw: { width: c.w, height: c.h, channels: 4 } }).webp({ quality, alphaQuality: 80, effort: 6 }).toFile(dest)
  console.log(`[art] ${file}  ${c.w}×${c.h}  ${(fs.statSync(dest).size / 1024).toFixed(0)} KB`)
}

/** 下沿 n% 渐收到深青（页面里下一个色块的颜色） */
function sink(c, from, color = '#08332e') {
  const col = rgb(color)
  for (let y = Math.floor(c.h * from); y < c.h; y++) {
    const a = step(c.h * from, c.h - 2, y)
    for (let x = 0; x < c.w; x++) put(c, x, y, col, a)
  }
}

async function wide() {
  const W = 2200, H = 880
  const c = canvas(W, H)
  // 远山：淡、虚，脚下化进雾里
  paintLayer(c, H, { seed: 11, base: 0.54, rough: 0.07, peaks: [[0.06, 0.22, 0.07], [0.19, 0.12, 0.06], [0.83, 0.27, 0.065], [0.93, 0.17, 0.05], [0.71, 0.09, 0.07]], top: '#8fb0a8', bottom: '#dfe0cc', pool: '#6f958d', alpha: 0.72, alphaBottom: 0.08, fade: 0.2, washAmp: 34 })
  paintLayer(c, H, { seed: 23, base: 0.63, rough: 0.075, peaks: [[0.13, 0.23, 0.085], [0.3, 0.07, 0.09], [0.76, 0.2, 0.08], [0.9, 0.29, 0.07], [0.55, 0.035, 0.12]], top: '#4f837a', bottom: '#b7c4b2', pool: '#2f665d', alpha: 0.92, alphaBottom: 0.45, fade: 0.2, washAmp: 40, goldEdge: 2.2, flecks: 0.25 })
  mist(c, H, { y: 0.66, thick: 0.035, seed: 31, alpha: 0.85 })
  // 中景：主色石青
  const mid = paintLayer(c, H, { seed: 37, base: 0.73, rough: 0.08, peaks: [[0.02, 0.2, 0.09], [0.21, 0.11, 0.1], [0.82, 0.18, 0.09], [1, 0.22, 0.08], [0.44, 0.045, 0.1]], top: '#276a60', bottom: '#4f8578', pool: '#10463f', alpha: 0.98, alphaBottom: 0.9, fade: 0.26, washAmp: 52, goldEdge: 3.4, veins: 2, flecks: 0.8 })
  for (const [u, s, k] of [[0.03, 96, 1], [0.062, 66, 4], [0.905, 104, 5], [0.938, 70, 2]]) {
    const x = Math.round(u * W)
    pine(c, x, mid[x] + 6, s, k, rgb('#0d3d37'))
  }
  mist(c, H, { y: 0.8, thick: 0.03, seed: 43, alpha: 0.55 })
  paintLayer(c, H, { seed: 53, base: 0.85, rough: 0.075, peaks: [[0.12, 0.085, 0.13], [0.5, 0.05, 0.12], [0.7, 0.095, 0.11], [0.98, 0.1, 0.1]], top: '#17524a', bottom: '#1d594f', pool: '#0a3631', alpha: 1, alphaBottom: 1, fade: 0.2, washAmp: 46, goldEdge: 3.8, veins: 2, flecks: 1.1 })
  paintLayer(c, H, { seed: 71, base: 0.945, rough: 0.055, peaks: [[0.28, 0.05, 0.12], [0.88, 0.06, 0.12]], top: '#0e433c', bottom: '#08332e', pool: '#06302b', alpha: 1, alphaBottom: 1, fade: 0.12, washAmp: 26, goldEdge: 3, veins: 1, flecks: 0.6 })
  sink(c, 0.93)
  await save(c, 'shanshui-wide.webp')
}

/** 手机用：同一套画法，竖一点的构图 */
async function tall() {
  const W = 900, H = 760
  const c = canvas(W, H)
  paintLayer(c, H, { seed: 12, base: 0.44, rough: 0.07, peaks: [[0.08, 0.2, 0.15], [0.88, 0.25, 0.13]], top: '#8fb0a8', bottom: '#dfe0cc', pool: '#6f958d', alpha: 0.72, alphaBottom: 0.08, fade: 0.2, washAmp: 34 })
  paintLayer(c, H, { seed: 24, base: 0.55, rough: 0.075, peaks: [[0.06, 0.17, 0.16], [0.95, 0.22, 0.14], [0.6, 0.04, 0.2]], top: '#4f837a', bottom: '#b7c4b2', pool: '#2f665d', alpha: 0.92, alphaBottom: 0.45, fade: 0.2, washAmp: 40, goldEdge: 2.2, flecks: 0.25 })
  mist(c, H, { y: 0.58, thick: 0.035, seed: 32, alpha: 0.85 })
  const mid = paintLayer(c, H, { seed: 38, base: 0.67, rough: 0.07, peaks: [[0, 0.16, 0.2], [1, 0.19, 0.18], [0.45, 0.035, 0.2]], top: '#276a60', bottom: '#4f8578', pool: '#10463f', alpha: 0.98, alphaBottom: 0.9, fade: 0.26, washAmp: 52, goldEdge: 3.2, veins: 2, flecks: 0.8 })
  for (const [u, s, k] of [[0.05, 78, 1], [0.93, 84, 5]]) {
    const x = Math.round(u * W)
    pine(c, x, mid[x] + 5, s, k, rgb('#0d3d37'))
  }
  paintLayer(c, H, { seed: 54, base: 0.81, rough: 0.07, peaks: [[0.18, 0.08, 0.22], [0.82, 0.09, 0.2]], top: '#17524a', bottom: '#1d594f', pool: '#0a3631', alpha: 1, alphaBottom: 1, fade: 0.2, washAmp: 46, goldEdge: 3.4, veins: 2, flecks: 1.1 })
  paintLayer(c, H, { seed: 72, base: 0.93, rough: 0.055, peaks: [[0.55, 0.05, 0.25]], top: '#0e433c', bottom: '#08332e', pool: '#06302b', alpha: 1, alphaBottom: 1, fade: 0.12, washAmp: 26, goldEdge: 2.8, veins: 1, flecks: 0.6 })
  sink(c, 0.92)
  await save(c, 'shanshui-tall.webp')
}

await wide()
await tall()
