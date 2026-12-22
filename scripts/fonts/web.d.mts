export function webCharsets(all: Set<string>, root?: string): { title: Set<string>; lore: Set<string>; rest: string[] }
export function unicodeRange(chars: Iterable<string>): string
export function buildWebFont(options: {
  data: Buffer
  licenseFile: string
  all: Set<string>
  root?: string
  log?: (line: string) => void
}): Promise<{ slice: string; file: string; bytes: number; chars: number }[]>
