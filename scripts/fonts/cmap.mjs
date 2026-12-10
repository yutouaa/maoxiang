// 最小 TrueType cmap 读取器：返回字体实际映射了字形的码点集合。
// 只支持 format 4 与 format 12，足够读 subset-font 的输出和 Noto / 霞鹜文楷。

export function readCmap(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  const numTables = dv.getUint16(4)
  let cmapOffset = -1
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16
    const tag = String.fromCharCode(dv.getUint8(rec), dv.getUint8(rec + 1), dv.getUint8(rec + 2), dv.getUint8(rec + 3))
    if (tag === 'cmap') {
      cmapOffset = dv.getUint32(rec + 8)
      break
    }
  }
  if (cmapOffset < 0) throw new Error('字体里没有 cmap 表')
  const count = dv.getUint16(cmapOffset + 2)
  const subtables = []
  for (let i = 0; i < count; i++) {
    const rec = cmapOffset + 4 + i * 8
    const platform = dv.getUint16(rec)
    const encoding = dv.getUint16(rec + 2)
    const offset = cmapOffset + dv.getUint32(rec + 4)
    subtables.push({ platform, encoding, offset, format: dv.getUint16(offset) })
  }
  const result = new Set()
  // 把所有 format 4 / 12 子表合并，覆盖 BMP 与增补平面
  for (const st of subtables) {
    if (st.format === 12) readFormat12(dv, st.offset, result)
    else if (st.format === 4) readFormat4(dv, st.offset, result)
  }
  return result
}

function readFormat12(dv, off, out) {
  const nGroups = dv.getUint32(off + 12)
  for (let g = 0; g < nGroups; g++) {
    const p = off + 16 + g * 12
    const start = dv.getUint32(p)
    const end = dv.getUint32(p + 4)
    const startGlyph = dv.getUint32(p + 8)
    for (let c = start; c <= end; c++) if (startGlyph + (c - start) !== 0) out.add(c)
  }
}

function readFormat4(dv, off, out) {
  const segX2 = dv.getUint16(off + 6)
  const segCount = segX2 / 2
  const endBase = off + 14
  const startBase = endBase + segX2 + 2
  const deltaBase = startBase + segX2
  const rangeBase = deltaBase + segX2
  for (let s = 0; s < segCount; s++) {
    const end = dv.getUint16(endBase + s * 2)
    const start = dv.getUint16(startBase + s * 2)
    const delta = dv.getInt16(deltaBase + s * 2)
    const rangeOffset = dv.getUint16(rangeBase + s * 2)
    if (start === 0xffff) continue
    for (let c = start; c <= end; c++) {
      let glyph
      if (rangeOffset === 0) {
        glyph = (c + delta) & 0xffff
      } else {
        const gp = rangeBase + s * 2 + rangeOffset + (c - start) * 2
        if (gp + 2 > dv.byteLength) continue
        glyph = dv.getUint16(gp)
        if (glyph !== 0) glyph = (glyph + delta) & 0xffff
      }
      if (glyph !== 0) out.add(c)
    }
  }
}
