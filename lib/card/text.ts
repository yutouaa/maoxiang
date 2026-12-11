// 宠物名过滤：卡片字体是子集，宠物名是用户输入，字体里没有的字符（emoji、生僻字、控制符）要在出图前去掉，
// 否则 satori 会渲染成空白，或者去外网拉 emoji 图。

export const NAME_MAX_CHARS = 12

export function sanitizeName(raw: string, renderable: ReadonlySet<string>, fallback: string): string {
  let out = ''
  let count = 0
  // 按码点遍历，不拆代理对；全角空格、制表符一律当普通空格处理后合并
  for (const ch of raw.normalize('NFC').replace(/[\s　]+/g, ' ')) {
    if (count >= NAME_MAX_CHARS) break
    if (ch === ' ') {
      if (out === '' || out.endsWith(' ')) continue
      out += ch
      count++
      continue
    }
    if (renderable.has(ch)) {
      out += ch
      count++
    }
  }
  out = out.trim()
  return out === '' ? fallback : out
}

/** 命格名：日柱纳音 + 后缀，如「大林木」+「命」 */
export function fateTitle(nayin: string, suffix: string): string {
  return nayin.endsWith(suffix) ? nayin : nayin + suffix
}
