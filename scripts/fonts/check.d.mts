export interface CoverageReport {
  missing: { char: string; why: string }[]
  fallback: string[]
  bySource: Record<string, string>
  counts: { used: number; body: number; title: number }
}
export function checkCoverage(root?: string): CoverageReport
