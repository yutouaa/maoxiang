// 认定书的底图：米黄天、青绿远山、泥金勾线与金点、深青边框与金角。
// 全部由确定性的 SVG 生成（同样的尺寸永远得到同一张），不带任何文字，与物种无关。

const f = (n: number) => Math.round(n * 10) / 10

function random(seed: number) {
  let s = seed
  return () => (s = (s * 48271) % 2147483647) / 2147483647
}

type Point = [number, number]

/** 一条山脊：两层起伏叠一点抖动。 */
function ridge(width: number, y: number, amp: number, phase: number, rnd: () => number): Point[] {
  const pts: Point[] = []
  for (let x = -24; x <= width + 24; x += 24) {
    const h = Math.sin(x / 131 + phase) * 0.62 + Math.sin(x / 53 + phase * 2.3) * 0.24 + (rnd() - 0.5) * 0.2
    pts.push([x, y - h * amp])
  }
  return pts
}

function smooth(p: Point[]): string {
  let d = `M${f(p[0][0])} ${f(p[0][1])}`
  for (let i = 1; i < p.length; i++) {
    const [px, py] = p[i - 1]
    const [x, y] = p[i]
    d += `Q${f(px)} ${f(py)} ${f((px + x) / 2)} ${f((py + y) / 2)}`
  }
  const [lx, ly] = p[p.length - 1]
  return `${d}L${f(lx)} ${f(ly)}`
}

function specks(p: Point[], count: number, depth: number, rnd: () => number): string {
  return Array.from({ length: count }, () => {
    const [x, y] = p[Math.floor(rnd() * p.length)]
    return `<circle cx="${f(x + (rnd() - 0.5) * 56)}" cy="${f(y + 6 + rnd() ** 2 * depth)}" r="${f(0.8 + rnd() ** 3 * 2.6)}" fill="#ecd08a" opacity="${f(0.2 + rnd() * 0.65)}"/>`
  }).join('')
}

const GOLD =
  '<linearGradient id="gold" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#b08630"/><stop offset="0.3" stop-color="#f1d995"/><stop offset="0.62" stop-color="#b8923c"/><stop offset="1" stop-color="#ead08a"/></linearGradient>'

/** 一角的回纹金角；其余三角靠翻转得到。 */
const CORNER = 'M0 0H96V8H8V96H0ZM16 16H72V24H24V72H16ZM32 32H56V56H48V40H40V48H32Z'

export function certificateScenery(width: number, height: number): string {
  const rnd = random(5)
  // 一层山：渐变底色，叠一层噪声晕染出水墨的浓淡，边缘用位移打毛，山脊一道泥金
  const layer = (id: string, top: string, bottom: string, wash: string, p: Point[], line: number, opacity = 1) => {
    const shape = `${smooth(p)}L${width + 30} ${height}L-30 ${height}Z`
    return (
      `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>` +
      `<g filter="url(#brush)" opacity="${opacity}">` +
      `<path d="${shape}" fill="url(#${id})"/>` +
      `<path d="${shape}" fill="${wash}" filter="url(#mottle)"/>` +
      `<path d="${smooth(p)}" fill="none" stroke="url(#gold)" stroke-width="${line}"/>` +
      '</g>'
    )
  }
  const ranges: [number, number, number][] = [
    [1090, 46, 0.9],
    [1140, 52, 2.2],
    [1190, 46, 3.6],
    [1282, 34, 5.4],
  ]
  const [haze, far, mid, near] = ranges.map(([y, amp, phase]) => ridge(width, y, amp, phase, rnd))
  const corner = (x: number, y: number, sx: number, sy: number) => `<path transform="translate(${x} ${y}) scale(${sx} ${sy})" d="${CORNER}" fill="url(#gold)"/>`
  const fibers = Array.from({ length: 1100 }, () => {
    const x = rnd() * width
    const y = rnd() * height * 0.74
    const len = 3 + rnd() * 12
    const a = rnd() * Math.PI
    return `M${f(x)} ${f(y)}l${f(Math.cos(a) * len)} ${f(Math.sin(a) * len)}`
  }).join('')
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs>${GOLD}<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7f3de"/><stop offset="0.48" stop-color="#f6ecd4"/><stop offset="0.7" stop-color="#f2dfc4"/><stop offset="1" stop-color="#e9e3c8"/></linearGradient>` +
    '<filter id="soft" x="-40%" y="-300%" width="180%" height="700%"><feGaussianBlur stdDeviation="16"/></filter>' +
    '<filter id="brush" x="-5%" y="-10%" width="110%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.018 0.05" numOctaves="3" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="16" xChannelSelector="R" yChannelSelector="G"/></filter>' +
    '<filter id="mottle" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.007 0.022" numOctaves="5" seed="9" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 3.2 -1.35" result="a"/><feFlood flood-color="#03201d" flood-opacity="0.55"/><feComposite in2="a" operator="in" result="ink"/><feComposite in="ink" in2="SourceGraphic" operator="in"/></filter></defs>' +
    `<rect width="${width}" height="${height}" fill="url(#sky)"/>` +
    `<path d="${fibers}" stroke="#9a7f4d" stroke-opacity="0.18" stroke-width="1" fill="none"/>` +
    layer('haze', '#b9cfbf', '#e4e0c4', '#000', haze, 1, 0.6) +
    layer('far', '#7fab9d', '#cfd6bc', '#000', far, 1.8, 0.92) +
    `<g filter="url(#soft)" fill="#f6edd2" opacity="0.85"><ellipse cx="170" cy="1176" rx="260" ry="17"/><ellipse cx="900" cy="1160" rx="300" ry="19"/></g>` +
    layer('mid', '#2f7a6e', '#124940', '#000', mid, 2.6) +
    specks(mid, 230, 110, rnd) +
    `<g filter="url(#soft)" fill="#a9c9bb" opacity="0.3"><ellipse cx="540" cy="1262" rx="420" ry="15"/></g>` +
    layer('near', '#10463f', '#052320', '#000', near, 3.2) +
    specks(near, 320, 160, rnd) +
    // 边框：深青外缘、两道金线、四角回纹
    `<rect x="12" y="12" width="${width - 24}" height="${height - 24}" fill="none" stroke="#0b3a35" stroke-width="24"/>` +
    `<rect x="28" y="28" width="${width - 56}" height="${height - 56}" fill="none" stroke="url(#gold)" stroke-width="3"/>` +
    `<rect x="37" y="37" width="${width - 74}" height="${height - 74}" fill="none" stroke="url(#gold)" stroke-width="1" opacity="0.8"/>` +
    corner(28, 28, 1, 1) +
    corner(width - 28, 28, -1, 1) +
    corner(28, height - 28, 1, -1) +
    corner(width - 28, height - 28, -1, -1) +
    '</svg>'
  )
}

/** 肖像外的金环：两道细圈夹一圈刻度，像罗盘的边。 */
export function portraitRing(radius: number): { svg: string; size: number } {
  const size = (radius + 36) * 2
  const c = size / 2
  const ticks = Array.from({ length: 96 }, (_, i) => {
    const a = (i / 96) * Math.PI * 2
    const inner = radius + (i % 8 === 0 ? 12 : 16)
    const outer = radius + 24
    return `M${f(c + Math.cos(a) * inner)} ${f(c + Math.sin(a) * inner)}L${f(c + Math.cos(a) * outer)} ${f(c + Math.sin(a) * outer)}`
  }).join('')
  return {
    size,
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs>${GOLD}</defs>` +
      `<circle cx="${c}" cy="${c}" r="${radius + 8}" fill="none" stroke="url(#gold)" stroke-width="2.5"/>` +
      `<path d="${ticks}" stroke="#a9853a" stroke-width="1.6" fill="none"/>` +
      `<circle cx="${c}" cy="${c}" r="${radius + 28}" fill="none" stroke="url(#gold)" stroke-width="1.2"/>` +
      '</svg>',
  }
}

/** 网页用的一条远山：同一套画法但不带噪声滤镜，手机上也画得动。宽高比 4:1。 */
export function mountainStrip(): string {
  const rnd = random(12)
  const width = 960
  const height = 240
  const shapes = [
    { y: 92, amp: 44, phase: 0.6, top: '#a9c6b6', bottom: '#dfe0c4', line: 1.6, specks: 0 },
    { y: 140, amp: 42, phase: 2.9, top: '#2f7a6e', bottom: '#17534a', line: 2.4, specks: 120 },
    { y: 200, amp: 28, phase: 5.2, top: '#10463f', bottom: '#062a27', line: 3, specks: 160 },
  ]
  const body = shapes
    .map((l, i) => {
      const p = ridge(width, l.y, l.amp, l.phase, rnd)
      return (
        `<linearGradient id="m${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${l.top}"/><stop offset="1" stop-color="${l.bottom}"/></linearGradient>` +
        `<path d="${smooth(p)}L${width + 30} ${height}L-30 ${height}Z" fill="url(#m${i})"/>` +
        `<path d="${smooth(p)}" fill="none" stroke="url(#gold)" stroke-width="${l.line}"/>` +
        specks(p, l.specks, 60, rnd)
      )
    })
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMax slice"><defs>${GOLD}</defs>${body}</svg>`
}
