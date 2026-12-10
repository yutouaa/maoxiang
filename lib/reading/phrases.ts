import { z } from "zod";
import { RELATION_TYPES, SEASON_STATES, TEN_GODS, ELEMENTS } from "./terms";

/** 每条短语的字数上限（任务书验收：每条 ≤ 60 字）。 */
export const MAX_PHRASE_CHARS = 60;

const phrase = z.string().min(1).refine((s) => [...s].length <= MAX_PHRASE_CHARS, `短语不得超过 ${MAX_PHRASE_CHARS} 字`);

const tenGodEntry = z.object({ overview: phrase, year: phrase, month: phrase }).strict();
const relationEntry = z.object({ year: phrase, month: phrase, day: phrase }).strict();
const stateEntry = z.object({ label: z.string().min(1).max(12), phrase }).strict();

function exactKeys<T extends readonly string[]>(keys: T, value: z.ZodType) {
  return z.record(z.string(), value).superRefine((rec, ctx) => {
    const missing = keys.filter((k) => !(k in rec));
    const extra = Object.keys(rec).filter((k) => !keys.includes(k));
    if (missing.length > 0) ctx.addIssue({ code: "custom", message: `缺少：${missing.join("、")}` });
    if (extra.length > 0) ctx.addIssue({ code: "custom", message: `多出：${extra.join("、")}` });
  });
}

const PhrasesSchema = z.object({
  schemaVersion: z.literal(1),
  $comment: z.string().optional(),
  tenGods: exactKeys(TEN_GODS, tenGodEntry),
  relations: exactKeys(RELATION_TYPES, relationEntry),
  seasonState: exactKeys(SEASON_STATES, stateEntry),
  dayMaster: exactKeys(ELEMENTS, phrase),
});

export type TenGod = (typeof TEN_GODS)[number];
export type RelationType = (typeof RELATION_TYPES)[number];
export type SeasonState = (typeof SEASON_STATES)[number];
export type Element = (typeof ELEMENTS)[number];

export interface PhraseLibrary {
  tenGods: Record<TenGod, { overview: string; year: string; month: string }>;
  relations: Record<RelationType, { year: string; month: string; day: string }>;
  seasonState: Record<SeasonState, { label: string; phrase: string }>;
  dayMaster: Record<Element, string>;
}

/** 校验并返回推演短语库：十神、冲合刑害破、旺相休囚死、五行必须齐全，每条不超过 60 字。 */
export function parsePhrases(data: unknown, label = "phrases.json"): PhraseLibrary {
  const r = PhrasesSchema.safeParse(data);
  if (!r.success) {
    const detail = r.error.issues.map((i) => `${i.path.join(".") || "/"}：${i.message}`).join("\n");
    throw new Error(`${label} 校验失败：\n${detail}`);
  }
  return r.data as unknown as PhraseLibrary;
}

/** 库里全部短语文字（含状态标签），红线扫描用。 */
export function allPhraseTexts(lib: PhraseLibrary): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  for (const [god, v] of Object.entries(lib.tenGods)) {
    for (const [slot, text] of Object.entries(v)) out.push({ path: `tenGods.${god}.${slot}`, text });
  }
  for (const [rel, v] of Object.entries(lib.relations)) {
    for (const [slot, text] of Object.entries(v)) out.push({ path: `relations.${rel}.${slot}`, text });
  }
  for (const [state, v] of Object.entries(lib.seasonState)) {
    out.push({ path: `seasonState.${state}.label`, text: v.label }, { path: `seasonState.${state}.phrase`, text: v.phrase });
  }
  for (const [el, text] of Object.entries(lib.dayMaster)) out.push({ path: `dayMaster.${el}`, text });
  return out;
}
