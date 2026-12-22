export function webCharsets(all: Set<string>, root?: string): { title: Set<string>; lore: Set<string>; rest: string[] }
export function unicodeRange(chars: Iterable<string>): string
import type { WebFont } from './config.mjs'
export function buildWebFont(options: {
  font: WebFont
  data: Buffer
  licenseFile: string
  all: Set<string>
  root?: string
  log?: (line: string) => void
}): Promise<{ slice: string; file: string; bytes: number; chars: number }[]>
