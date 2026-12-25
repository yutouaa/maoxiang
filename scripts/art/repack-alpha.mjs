// 带透明底的 webp 瘦身：颜色一个字节不动，只把透明度（ALPH 块）重新打包。
//   node scripts/art/repack-alpha.mjs <源.webp> <目标.webp> [alphaQuality=78]
// 抠出来的照片里透明度常占文件的三成到七成，原先编得很满（约 87~92 档）。做法：
//   1. VP8（颜色）块原样拷贝，所以颜色与原图逐像素相同，不是“再压一次”；
//   2. 透明度按 alphaQuality 把层级压少（libwebp 自己的 QuantizeLevels；75 档约 56 层，每个像素最多差 2/255，毛边上看不出），
//      再用 VP8L 无损流重新打包，几种参数各试一遍取最小；
//   3. alphaQuality 取 100 表示不动层级，只重新打包：透明度与原图逐像素相同，只能省 1%~8%。
// 只在 VP8X + ALPH + VP8 结构的文件上用（sharp 的 webp 输出带透明时就是这个结构）。不带透明的图没有又小又不走样的重编码，别用它。
// 换完要按 docs/art.md 的规矩用新文件名，别原位替换。
import fs from 'node:fs'
import sharp from 'sharp'

sharp.cache(false)

/** RIFF 里的块：{ t: 四字符标记, data } */
function chunks(buf) {
  const out = []
  for (let i = 12; i < buf.length; ) {
    const n = buf.readUInt32LE(i + 4)
    out.push({ t: buf.toString('latin1', i, i + 4), data: buf.subarray(i + 8, i + 8 + n) })
    i += 8 + n + (n & 1)
  }
  return out
}

function chunk(tag, data) {
  const head = Buffer.alloc(8)
  head.write(tag, 0, 'latin1')
  head.writeUInt32LE(data.length, 4)
  return Buffer.concat([head, data, Buffer.alloc(data.length & 1)])
}

/** 透明度放进绿通道编成 VP8L 无损流，去掉 5 字节头（签名与尺寸）：ALPH 里要的是不带头的图像流 */
async function losslessStream(alpha, width, height, options) {
  const rgb = Buffer.alloc(width * height * 3)
  for (let i = 0; i < width * height; i++) rgb[i * 3 + 1] = alpha[i]
  const webp = await sharp(rgb, { raw: { width, height, channels: 3 } })
    .webp({ lossless: true, ...options })
    .toBuffer()
  return chunks(webp).find((c) => c.t === 'VP8L').data.subarray(5)
}

async function repackAlpha(buf, alphaQuality) {
  const parts = chunks(buf)
  const vp8x = parts.find((c) => c.t === 'VP8X')
  const alph = parts.find((c) => c.t === 'ALPH')
  const vp8 = parts.find((c) => c.t === 'VP8 ')
  if (!vp8x || !alph || !vp8) throw new Error('不是 VP8X + ALPH + VP8 结构的 webp')

  const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true })
  const { width, height } = info
  const alpha = Buffer.alloc(width * height)
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3]

  if (alphaQuality < 100) {
    // 让 libwebp 自己把透明度压到这一档，再解出来当作要打包的层级（颜色用最低画质，反正不要）
    const probe = await sharp(data, { raw: { width, height, channels: 4 } })
      .webp({ quality: 1, effort: 0, alphaQuality })
      .toBuffer()
    const decoded = await sharp(probe).raw().toBuffer()
    for (let i = 0; i < alpha.length; i++) alpha[i] = decoded[i * 4 + 3]
  }

  let best = null
  for (const effort of [4, 5, 6]) {
    for (const quality of [50, 75, 100]) {
      const stream = await losslessStream(alpha, width, height, { effort, quality })
      if (!best || stream.length < best.length) best = stream
    }
  }
  // 头一个字节：保留原来的预处理标记，压缩方式改成 1（VP8L）；滤波为 0（原图也是 0，下面解码自检会兜住）
  const newAlph = Buffer.concat([Buffer.from([(alph.data[0] & 0xf0) | 0x01]), best])
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), chunk('VP8X', vp8x.data), chunk('ALPH', newAlph), chunk('VP8 ', vp8.data)])
  const head = Buffer.alloc(8)
  head.write('RIFF', 0, 'latin1')
  head.writeUInt32LE(body.length, 4)
  const out = Buffer.concat([head, body])

  // 自检：颜色块字节相同；解码后透明度与预期逐字节相同；颜色（不透明处）逐字节相同
  if (Buffer.compare(chunks(out).find((c) => c.t === 'VP8 ').data, vp8.data) !== 0) throw new Error('VP8 块被改动')
  const back = await sharp(out).raw().toBuffer()
  let maxErr = 0
  let sumErr = 0
  for (let i = 0; i < alpha.length; i++) {
    if (back[i * 4 + 3] !== alpha[i]) throw new Error('解码出的透明度与预期不符')
    if (alpha[i] !== 0 && (back[i * 4] !== data[i * 4] || back[i * 4 + 1] !== data[i * 4 + 1] || back[i * 4 + 2] !== data[i * 4 + 2])) {
      throw new Error('颜色被改动')
    }
    const err = Math.abs(back[i * 4 + 3] - data[i * 4 + 3])
    maxErr = Math.max(maxErr, err)
    sumErr += err
  }
  if (alphaQuality === 100 && maxErr !== 0) throw new Error('alphaQuality=100 时透明度应当逐像素相同')
  return { out, maxErr, meanErr: sumErr / alpha.length }
}

const [src, dst, q = '78'] = process.argv.slice(2)
if (!src || !dst) {
  console.error('用法：node scripts/art/repack-alpha.mjs <源.webp> <目标.webp> [alphaQuality=78]')
  process.exit(2)
}
const from = fs.readFileSync(src)
const { out, maxErr, meanErr } = await repackAlpha(from, Number(q))
fs.writeFileSync(dst, out)
console.log(`${dst}  ${from.length} -> ${out.length} B (${((out.length / from.length - 1) * 100).toFixed(1)}%)  透明度最大差 ${maxErr}/255，平均 ${meanErr.toFixed(3)}`)
