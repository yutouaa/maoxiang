export const ROOT: string
export const TTF_DIR: string
export const WEB_DIR: string
export const MANIFEST: string
export const PIPELINE_VERSION: number
export const FONT_JOBS: {
  id: string
  family: string
  pkg: string
  file: string
  licenseFile: string
  charset: 'body' | 'title'
  target: 'truetype' | 'woff2'
  out: string
  glyphList: string | null
}[]
export interface WebFaceSet {
  name: string
  /** CHAR_SOURCES（web.mjs）里的名字，或一个返回字符的函数 */
  source: string | ((ctx: { root: string }) => Iterable<string>)
}
export interface WebFace {
  id: string
  family: string
  weight: string
  /** 不写表示源字体就在仓库里，file 是绝对路径 */
  pkg?: string
  file: string
  licenseFile: string
  css: string
  license: string
  sets: WebFaceSet[]
  restBlocks: number
  spaceIn?: string
  metrics?: string
  accept?: (ch: string) => boolean
  taken?: Set<string>
  fit?: { scale: number; dx?: number; dy?: number; advance?: number; tolerance?: number }
  /** 两个全角标点挨着时前一个收掉多少，em */
  squeeze?: number
  keepFeatures?: string[]
}
export const NEIFU_CHARS: Set<string>
export const WEB_KEEP_FEATURES: string[]
export const WEB_FACES: WebFace[]
export function isIgnorableChar(ch: string): boolean
