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
export const WEB_FONT: { family: string; pkg: string; file: string; licenseFile: string; css: string; license: string; restBlocks: number }
export function isIgnorableChar(ch: string): boolean
