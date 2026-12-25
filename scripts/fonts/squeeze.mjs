// 标点挤压：两个全角标点挨在一起时，中间空着整整一个字宽（「载：「」「（阳），」），行里像断开了一截。
// 按《中文排版需求》的做法，前一个标点收掉自己那半个字宽。霞鹜文楷没有带这份数据，浏览器就不会收，这里给字体补一张字距表（GPOS 的 kern）。
// 用 kern 不用 chws：各家浏览器默认都开字距，chws 目前只有 Chrome 认。只管横排，竖排不受影响。

/** 字面靠左、右边空半格的 */
const LEFT_HALF = '，。、；：！？）」』》〉】〕'
/** 字面靠右、左边空半格的 */
const RIGHT_HALF = '（「『《〈【〔'

const u16 = (...ns) => {
  const b = Buffer.alloc(ns.length * 2)
  ns.forEach((n, i) => b.writeUInt16BE(n & 0xffff, i * 2))
  return b
}

/** 裸 TrueType 的各张表 */
function readTables(ttf) {
  const tables = new Map()
  for (let i = 0; i < ttf.readUInt16BE(4); i++) {
    const rec = 12 + i * 16
    const at = ttf.readUInt32BE(rec + 8)
    tables.set(ttf.toString('latin1', rec, rec + 4), ttf.subarray(at, at + ttf.readUInt32BE(rec + 12)))
  }
  return tables
}

function checksum(buf) {
  let sum = 0
  for (let i = 0; i < buf.length; i += 4) sum = (sum + (i + 4 <= buf.length ? buf.readUInt32BE(i) : Buffer.concat([buf.subarray(i), Buffer.alloc(4)]).readUInt32BE(0))) >>> 0
  return sum
}

function writeTables(version, tables) {
  const names = [...tables.keys()].sort()
  const log = Math.floor(Math.log2(names.length))
  const head = Buffer.alloc(12 + names.length * 16)
  head.writeUInt32BE(version, 0)
  u16(names.length, 2 ** log * 16, log, names.length * 16 - 2 ** log * 16).copy(head, 4)
  const parts = [head]
  let offset = head.length
  names.forEach((name, i) => {
    // 总校验和按规定先当 0 算，最后再填
    const data = Buffer.from(tables.get(name))
    if (name === 'head') data.writeUInt32BE(0, 8)
    const rec = 12 + i * 16
    head.write(name, rec, 'latin1')
    head.writeUInt32BE(checksum(data), rec + 4)
    head.writeUInt32BE(offset, rec + 8)
    head.writeUInt32BE(data.length, rec + 12)
    const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)])
    parts.push(padded)
    offset += padded.length
  })
  const out = Buffer.concat(parts)
  const headAt = out.readUInt32BE(12 + names.indexOf('head') * 16 + 8)
  out.writeUInt32BE((0xb1b0afba - checksum(out)) >>> 0, headAt + 8)
  return out
}

/** cmap 里这些字各自的字形号（format 4 或 12；字体源的常用区一定在里面） */
function glyphIds(cmap, chars) {
  const subtables = Array.from({ length: cmap.readUInt16BE(2) }, (_, i) => cmap.subarray(cmap.readUInt32BE(4 + i * 8 + 4)))
  const lookup = (cp) => {
    for (const t of subtables) {
      if (t.readUInt16BE(0) === 12) {
        for (let g = 0; g < t.readUInt32BE(12); g++) {
          const at = 16 + g * 12
          if (cp >= t.readUInt32BE(at) && cp <= t.readUInt32BE(at + 4)) return t.readUInt32BE(at + 8) + cp - t.readUInt32BE(at)
        }
      } else if (t.readUInt16BE(0) === 4) {
        const seg = t.readUInt16BE(6)
        for (let s = 0; s < seg; s += 2) {
          if (cp > t.readUInt16BE(14 + s) || cp < t.readUInt16BE(16 + seg + s)) continue
          const delta = t.readUInt16BE(16 + seg * 2 + s)
          const range = t.readUInt16BE(16 + seg * 3 + s)
          if (range === 0) return (cp + delta) & 0xffff
          const g = t.readUInt16BE(16 + seg * 3 + s + range + (cp - t.readUInt16BE(16 + seg + s)) * 2)
          return g && (g + delta) & 0xffff
        }
      }
    }
    return 0
  }
  return [...chars].map((c) => lookup(c.codePointAt(0))).filter(Boolean)
}

/** 每个字形自成一段的分类表（ClassDef 与 Coverage 都要求按字形号升序） */
const byGlyph = (pairs) => [...pairs].sort((a, b) => a[0] - b[0])
const classDef = (pairs) => Buffer.concat([u16(2, pairs.length), ...byGlyph(pairs).map(([g, c]) => u16(g, g, c))])

/** 只有一条规则的 GPOS：前一个是标点、后一个也是标点，前一个的字宽减去 half */
function kernTable(left, right, half) {
  const first = [...left.map((g) => [g, 1]), ...right.map((g) => [g, 2])]
  const coverage = Buffer.concat([u16(1, first.length), ...byGlyph(first).map(([g]) => u16(g))])
  const class1 = classDef(first)
  const class2 = classDef(first)
  // 行：前一个的类；列：后一个的类。0 是别的字。前引号后面紧跟后引号（空引号）不收
  const values = u16(0, 0, 0, 0, -half, -half, 0, 0, -half)
  const header = 16 + values.length
  const pairPos = Buffer.concat([
    u16(2, header, 4 /* 只改前一个的字宽 */, 0, header + coverage.length, header + coverage.length + class1.length, 3, 3),
    values,
    coverage,
    class1,
    class2,
  ])
  const lookupList = Buffer.concat([u16(1, 4), u16(2 /* PairPos */, 0, 1, 8), pairPos])
  const scriptList = Buffer.concat([u16(1), Buffer.from('DFLT'), u16(8), u16(4, 0), u16(0, 0xffff, 1, 0)])
  const featureList = Buffer.concat([u16(1), Buffer.from('kern'), u16(8), u16(0, 1, 0)])
  return Buffer.concat([u16(1, 0, 10, 10 + scriptList.length, 10 + scriptList.length + featureList.length), scriptList, featureList, lookupList])
}

/**
 * @param {Buffer} ttf 裸 TrueType，自己没有字距规则（有的话说明字体源换了，先看看它是不是已经带了挤压）
 * @param {number} amount 收掉多少，单位 em
 * @returns {Buffer}
 */
export function squeezePunctuation(ttf, amount = 0.5) {
  const tables = readTables(ttf)
  // 霞鹜文楷带着一张空的 GPOS（一条规则也没有），换掉它
  const gpos = tables.get('GPOS')
  if (gpos && gpos.readUInt16BE(gpos.readUInt16BE(8)) > 0) throw new Error('字体的 GPOS 里已经有规则，不能整张换掉：看看它自己有没有标点挤压')
  const unitsPerEm = tables.get('head').readUInt16BE(18)
  const cmap = tables.get('cmap')
  tables.set('GPOS', kernTable(glyphIds(cmap, LEFT_HALF), glyphIds(cmap, RIGHT_HALF), Math.round(unitsPerEm * amount)))
  return writeTables(ttf.readUInt32BE(0), tables)
}
