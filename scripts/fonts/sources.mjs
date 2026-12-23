// 收字时读仓库文件的几个小工具，web.mjs（标题、古籍）与 page-chars.mjs（正文）共用。
import fs from 'node:fs'
import path from 'node:path'
import { isIgnorableChar } from './config.mjs'

export function walkFiles(dir, match, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name)
    if (ent.isDirectory()) walkFiles(p, match, out)
    else if (match(ent.name)) out.push(p)
  }
  return out
}

export function strings(value, out) {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) for (const v of value) strings(v, out)
  else if (value && typeof value === 'object') for (const v of Object.values(value)) strings(v, out)
  return out
}

export const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))

export function addChars(set, text) {
  for (const ch of text) if (!isIgnorableChar(ch)) set.add(ch)
}

export function speciesDirs(root) {
  const dir = path.join(root, 'species')
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name))
}
