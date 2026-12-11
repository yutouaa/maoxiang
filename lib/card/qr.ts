import QRCode from 'qrcode'

/** 二维码输出成 SVG 的 data URI。按行合并连续黑格，路径比逐格短得多。 */
export function qrDataUri(text: string, size: number, dark: string, light: string): string {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' })
  const n = qr.modules.size
  const bits = qr.modules.data
  let d = ''
  for (let y = 0; y < n; y++) {
    let x = 0
    while (x < n) {
      if (!bits[y * n + x]) {
        x++
        continue
      }
      const start = x
      while (x < n && bits[y * n + x]) x++
      d += `M${start} ${y}h${x - start}v1h-${x - start}z`
    }
  }
  const quiet = 2
  const total = n + quiet * 2
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-quiet} ${-quiet} ${total} ${total}" width="${size}" height="${size}" shape-rendering="crispEdges">` +
    `<rect x="${-quiet}" y="${-quiet}" width="${total}" height="${total}" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}
