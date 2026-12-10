export interface Charsets {
  used: Set<string>
  usedBySource: Map<string, Set<string>>
  body: Set<string>
  title: Set<string>
  files: string[]
  counts: { l1: number; l2: number }
}
export function collectCharsets(root?: string): Charsets
export function listSourceFiles(root?: string): string[]
export function sortedText(set: Set<string>): string
