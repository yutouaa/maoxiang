import type { WebFace } from './config.mjs'
export const CHAR_SOURCES: Record<string, (ctx: { root: string }) => Iterable<string>>
export function readSeasonStates(root?: string): string[]
export function faceCharsets(face: WebFace, all: Iterable<string>, root?: string): { sets: { name: string; chars: string[] }[]; rest: string[] }
export function faceFingerprintParts(face: WebFace, all: Iterable<string>, root?: string): string[]
export function unicodeRange(chars: Iterable<string>): string
export function buildWebFonts(options: {
  faces: WebFace[]
  loadSource: (face: WebFace) => { data: Buffer; license: string }
  all: Set<string>
  root?: string
  log?: (line: string) => void
}): Promise<{ face: string; slice: string; file: string; bytes: number; chars: number }[]>
