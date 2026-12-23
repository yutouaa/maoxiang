export const READING_CHARS_FILE: string
export function visibleText(source: string): string
export function pageChars(ctx: { root: string }): Record<'common' | 'shared' | 'result' | 'quiz' | 'info' | 'reading', Set<string>>
