// 规则版解读：不调模型，只用短语库和古籍条文拼出来。
// 模型出错、超时、校验不过，或当天预算用尽时用它兜底；文字全部来自我们自己审过的数据，不会越界。

import { normalizeObserved } from "../lore";
import type { ComposeDeps, ReadingPlan } from "./compose";
import type { PhraseLibrary } from "./phrases";
import type { CitationSource, ReadingInputs, ReadingSectionKey } from "./types";

export interface RulesBlock {
  text: string;
  basis: "classic" | "derived";
  citeIds: string[];
}

export interface RulesSection {
  key: ReadingSectionKey;
  title: string;
  blocks: RulesBlock[];
}

export interface RulesReading {
  sections: RulesSection[];
  /** 规则版里引用到的条文，按出现顺序。 */
  citations: CitationSource[];
}

const WITH_LABEL = { year: "年支", month: "月支", day: "日支" } as const;
const PILLAR_LABEL = { year: "年柱", month: "月柱" } as const;

function derived(text: string): RulesBlock {
  return { text, basis: "derived", citeIds: [] };
}

function overviewBlocks(inputs: ReadingInputs, phrases: PhraseLibrary, note: string): RulesBlock[] {
  const { chart, pet } = inputs;
  const state = phrases.seasonState[chart.dayMaster.seasonState as keyof PhraseLibrary["seasonState"]];
  const dm = phrases.dayMaster[chart.dayMaster.element as keyof PhraseLibrary["dayMaster"]];
  const yinYang = chart.dayMaster.yinYang === "yin" ? "阴" : "阳";
  const first = [`${pet.name}日主${chart.dayMaster.stem}${chart.dayMaster.element}（${yinYang}）。`, dm, state?.phrase]
    .filter(Boolean)
    .join("");
  const gods: string[] = [];
  for (const k of ["year", "month"] as const) {
    const god = chart.pillars[k].tenGod;
    const entry = god ? phrases.tenGods[god as keyof PhraseLibrary["tenGods"]] : undefined;
    if (entry) gods.push(`${PILLAR_LABEL[k]}${god}：${entry.overview}`);
  }
  const blocks = [derived(first)];
  if (gods.length > 0) blocks.push(derived(gods.join("")));
  blocks.push(derived(note));
  return blocks;
}

function flowBlocks(key: "year" | "month", inputs: ReadingInputs, phrases: PhraseLibrary, note: string): RulesBlock[] {
  const flow = key === "year" ? inputs.chart.flow.year : inputs.chart.flow.month;
  const label = key === "year" ? "今岁" : "本月";
  const god = phrases.tenGods[flow.tenGod as keyof PhraseLibrary["tenGods"]];
  const parts: string[] = [];
  if (god) parts.push(god[key]);
  for (const r of flow.relations) {
    const entry = phrases.relations[r.type as keyof PhraseLibrary["relations"]];
    if (entry) parts.push(entry[r.with]);
  }
  const head = `${label}流${key === "year" ? "年" : "月"}${flow.ganzhi}，对日主为${flow.tenGod}。`;
  return [derived(head + parts.join("")), derived(note)];
}

/** 规则版的文字块全部不含「」引文以外的引号；引文块恰好含一对「」，内容逐字取自条文。 */
function faceBlocks(inputs: ReadingInputs, deps: ComposeDeps, citations: CitationSource[]): RulesBlock[] {
  const { prompts } = deps;
  const copy = prompts.rules;
  const seen: string[] = [];
  if (deps.faces) {
    const { values } = normalizeObserved(deps.faces.vocab, inputs.features, deps.faces.minConfidence);
    for (const [feature, atoms] of values) {
      for (const atom of atoms) if (atom !== deps.faces.vocab.residual) seen.push(`${feature}${atom}`);
    }
  }
  const blocks: RulesBlock[] = [];
  if (seen.length > 0) blocks.push(derived(`${copy.seen}${seen.join("、")}。`));
  if (inputs.hits.length === 0) {
    blocks.push(derived(copy.noLore));
    return blocks;
  }
  // 强相合在前，弱相合在后，各自保持匹配时的顺序
  const ordered = [...inputs.hits].sort((a, b) => Number(b.strength === "full") - Number(a.strength === "full"));
  for (const h of ordered) {
    const lead = h.strength === "full" ? copy.quoteLead : copy.weakLead;
    blocks.push({ text: `《${h.citation.book}》${lead}：「${h.quote}」`, basis: "classic", citeIds: [h.entryId] });
    citations.push({ id: h.entryId, quote: h.quote, book: h.citation.book, layer: h.citation.layer });
  }
  return blocks;
}

/** 按计划的节拼出规则版解读。同一输入永远得到同一结果。 */
export function buildRulesReading(inputs: ReadingInputs, plan: ReadingPlan, deps: ComposeDeps): RulesReading {
  const note = deps.prompts.rules.derivedNote;
  const citations: CitationSource[] = [];
  const sections: RulesSection[] = plan.sections.map((key) => {
    const title = deps.prompts.sections[key].title;
    if (key === "overview") return { key, title, blocks: overviewBlocks(inputs, deps.phrases, note) };
    if (key === "face") return { key, title, blocks: faceBlocks(inputs, deps, citations) };
    return { key, title, blocks: flowBlocks(key, inputs, deps.phrases, note) };
  });
  return { sections, citations };
}

/** 连物种的短语库都读不到时的最后兜底：只用盘面上的干支，写一句话。 */
export function buildBareRules(inputs: ReadingInputs): RulesReading {
  const { chart, pet } = inputs;
  const text = `${pet.name}日主${chart.dayMaster.stem}${chart.dayMaster.element}，流年${chart.flow.year.ganzhi}，流月${chart.flow.month.ganzhi}。以上据五行生克推演，仅供参考。`;
  return { sections: [{ key: "overview", title: "命格总评", blocks: [derived(text)] }], citations: [] };
}
