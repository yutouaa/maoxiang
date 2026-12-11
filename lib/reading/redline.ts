import { z } from "zod";

const RedlineSchema = z.object({
  schemaVersion: z.literal(1),
  groups: z.record(z.string(), z.array(z.string().min(1)).min(1)),
  exempt: z.array(z.string().min(1)),
});

export interface Redline {
  groups: Readonly<Record<string, readonly string[]>>;
  exempt: readonly string[];
}

export interface RedlineHit {
  group: string;
  term: string;
  index: number;
}

export function parseRedline(data: unknown): Redline {
  const r = RedlineSchema.safeParse(data);
  if (!r.success) throw new Error(`红线词表格式不对：${r.error.issues.map((i) => i.message).join("；")}`);
  return { groups: r.data.groups, exempt: r.data.exempt };
}

/**
 * 找出文字里的红线词。命中的词若完全落在 exempt 词（盘面的技术名词，如十神「伤官」）的范围内，不算。
 * 返回按位置排序的全部命中，同一位置同一词只记一次。
 */
export function findRedlines(text: string, redline: Redline): RedlineHit[] {
  const exemptSpans: [number, number][] = [];
  for (const e of redline.exempt) {
    for (let at = text.indexOf(e); at !== -1; at = text.indexOf(e, at + 1)) exemptSpans.push([at, at + e.length]);
  }
  const hits: RedlineHit[] = [];
  for (const [group, terms] of Object.entries(redline.groups)) {
    for (const term of terms) {
      for (let at = text.indexOf(term); at !== -1; at = text.indexOf(term, at + 1)) {
        const end = at + term.length;
        if (exemptSpans.some(([s, e]) => at >= s && end <= e)) continue;
        hits.push({ group, term, index: at });
      }
    }
  }
  return hits.sort((a, b) => a.index - b.index || a.term.length - b.term.length);
}
