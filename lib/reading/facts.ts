import type { FeatureVocabulary } from "../lore";
import { normalizeObserved } from "../lore";
import type { LoreHitDetail } from "../lore";
import type { PhraseLibrary } from "./phrases";
import { pillarsOf, type CitationSource, type PillarFacts, type ReadingInputs, type ReadingSectionKey, type Whitelist } from "./types";

const SOURCE_LABEL: Record<PillarFacts["source"], string> = {
  birth: "按生日起",
  adoption: "按到家日起",
  substitute: "以到家日代用",
};

const PILLAR_NAME = { year: "年柱", month: "月柱", day: "日柱" } as const;
const RELATION_WITH = { year: "年支", month: "月支", day: "日支" } as const;

export function yinYangWord(v: "yin" | "yang"): string {
  return v === "yin" ? "阴" : "阳";
}

/** 名目（雅号）可能有多个，原文用「、」隔开。 */
export function splitTitles(name: string | null | undefined): string[] {
  return (name ?? "")
    .split(/[、，,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface FacesContext {
  vocab: FeatureVocabulary;
  minConfidence: number;
}

/** 本次解读允许出现的专有名词（全篇共用一份）。 */
export function buildWhitelist(
  inputs: ReadingInputs,
  phrases: PhraseLibrary,
  faces: FacesContext | null,
): Whitelist {
  const { chart, hits, features } = inputs;
  const ganzhi = new Set<string>();
  const nayin = new Set<string>();
  const tenGods = new Set<string>();
  const elements = new Set<string>();
  for (const p of pillarsOf(chart)) {
    ganzhi.add(p.ganzhi);
    nayin.add(p.nayin);
    if (p.tenGod) tenGods.add(p.tenGod);
    elements.add(p.stemElement);
    elements.add(p.branchElement);
  }
  ganzhi.add(chart.flow.year.ganzhi);
  ganzhi.add(chart.flow.month.ganzhi);
  tenGods.add(chart.flow.year.tenGod);
  tenGods.add(chart.flow.month.tenGod);
  elements.add(chart.dayMaster.element);
  for (const [el, n] of Object.entries(chart.elements)) if (n > 0) elements.add(el);

  const featureTerms = new Set<string>();
  if (faces) {
    const { values } = normalizeObserved(faces.vocab, features, faces.minConfidence);
    for (const [feature, atoms] of values) {
      featureTerms.add(feature);
      for (const atom of atoms) {
        featureTerms.add(atom);
        const spec = faces.vocab.atom(feature, atom);
        for (const alias of spec?.aliases ?? []) featureTerms.add(alias);
      }
    }
  }

  const titles = new Set<string>();
  const books = new Set<string>();
  for (const h of hits) {
    books.add(h.citation.book);
    if (h.strength === "full") for (const t of splitTitles(h.entryName)) titles.add(t);
  }

  const state = phrases.seasonState[chart.dayMaster.seasonState as keyof PhraseLibrary["seasonState"]];
  return {
    ganzhi,
    nayin,
    tenGods,
    elements,
    featureTerms,
    titles,
    books,
    stateLabels: new Set(state ? [state.label] : []),
    years: new Set([chart.flow.asOf.slice(0, 4)]),
  };
}

function list(set: ReadonlySet<string>): string {
  return [...set].join("、") || "无";
}

function pillarLine(key: "year" | "month" | "day", p: PillarFacts): string {
  const god = p.tenGod ? `对日主为${p.tenGod}` : "日柱即日主所在";
  const note = p.confidence === "low" || p.source !== "birth" ? `；${SOURCE_LABEL[p.source]}` : "";
  return `${PILLAR_NAME[key]} ${p.ganzhi}（纳音${p.nayin}；${god}${note}）`;
}

function relationsText(relations: { type: string; with: "year" | "month" | "day" }[]): string {
  if (relations.length === 0) return "与年支、月支、日支均无冲合刑害破。";
  return `与${relations.map((r) => `${RELATION_WITH[r.with]}相${r.type}`).join("、")}。`;
}

/**
 * 解读里引用并写评语的条文：强相合最多两条，第二条尽量讲另一个特征；一条强相合都没有时带一条弱相合。
 * 其余命中不进解读（以前凑满六条，后几条只能写「可作参照」的空话），由结果页在面相一节下折叠列出原文。
 */
export function narratedHits(hits: readonly LoreHitDetail[]): LoreHitDetail[] {
  const [first, ...rest] = hits.filter((h) => h.strength === "full");
  if (!first) return hits.slice(0, 1);
  const covered = new Set(first.matched.map((m) => m.feature));
  const second = rest.find((h) => h.matched.some((m) => !covered.has(m.feature))) ?? rest[0];
  return second ? [first, second] : [first];
}

/** 可引条文：编号到条文的映射。 */
export function citationSources(hits: readonly LoreHitDetail[]): Map<string, CitationSource> {
  return new Map(
    hits.map((h) => [h.entryId, { id: h.entryId, quote: h.quote, book: h.citation.book, layer: h.citation.layer }]),
  );
}

const POLARITY_LABEL: Record<string, string> = { 褒: "称许", 中性: "记述", 无法判定: "未定" };

/**
 * 给模型看的一条可引条文。不给条文原文：原文由系统在占位符处插入，模型看不到就无从复述、转述或曲解。
 * 只告诉它编号、强弱、雅号（仅强相合）、出处、已相合与尚未确认的特征，以及条文的口吻（称许或记述）。
 */
function hitLine(h: LoreHitDetail): string {
  const strength = h.strength === "full" ? "强" : "弱";
  const title = h.strength === "full" && h.entryName ? `雅号：${h.entryName}；` : "";
  const matched = h.matched.map((m) => `${m.feature}${m.value}`).join("、") || "无";
  const unconfirmed =
    h.unmatched.length > 0 ? `；尚未确认：${h.unmatched.map((u) => `${u.feature}${u.value}`).join("、")}` : "";
  const tone = POLARITY_LABEL[h.polarity] ?? "记述";
  return `- 编号 ${h.entryId}｜${strength}｜${title}出处：《${h.citation.book}》${h.citation.layer}｜已相合：${matched}${unconfirmed}｜条文口吻：${tone}（原文由系统插入，你看不到，不要猜测或转述其内容）`;
}

export interface SectionMaterial {
  /** 发给模型的材料正文。 */
  text: string;
  /** 本节可以引用的条文。 */
  allowed: Map<string, CitationSource>;
  /** 本节的推演素材（规则版降级文本与 critic 共用）。 */
  phrases: string[];
}

/** 把某一节要用的事实与推演素材排成文字。 */
export function buildSectionMaterial(
  key: ReadingSectionKey,
  inputs: ReadingInputs,
  phrases: PhraseLibrary,
  whitelist: Whitelist,
  faces: FacesContext | null,
  labels: { sex: Record<string, string>; animal: string },
): SectionMaterial {
  const { chart, pet } = inputs;
  const pet_ = `${pet.name}，${labels.sex[pet.sex] ?? labels.sex.unknown}`;
  const names = `【可用名词】干支：${list(whitelist.ganzhi)}；十神：${list(whitelist.tenGods)}；纳音：${list(whitelist.nayin)}；五行：${list(whitelist.elements)}`;

  if (key === "overview") {
    const state = phrases.seasonState[chart.dayMaster.seasonState as keyof PhraseLibrary["seasonState"]];
    const dm = phrases.dayMaster[chart.dayMaster.element as keyof PhraseLibrary["dayMaster"]];
    const material: string[] = [];
    if (dm) material.push(dm);
    if (state) material.push(state.phrase);
    for (const k of ["year", "month"] as const) {
      const god = chart.pillars[k].tenGod;
      const entry = god ? phrases.tenGods[god as keyof PhraseLibrary["tenGods"]] : undefined;
      if (entry) material.push(`${PILLAR_NAME[k]}${god}：${entry.overview}`);
    }
    const elements = Object.entries(chart.elements)
      .map(([el, n]) => `${el}${n}`)
      .join("，");
    const text = [
      `【宠物】${pet_}`,
      "【盘面】",
      pillarLine("year", chart.pillars.year),
      pillarLine("month", chart.pillars.month),
      pillarLine("day", chart.pillars.day),
      `日主 ${chart.dayMaster.stem}（${chart.dayMaster.element}，${yinYangWord(chart.dayMaster.yinYang)}）；月令之气：${state?.label ?? "未详"}`,
      `五行分布：${elements}`,
      "【推演素材】（据此重新措辞，不要逐字照抄）",
      ...material.map((m) => `- ${m}`),
      names,
      "【可引条文】无（本节不引古籍）",
    ].join("\n");
    return { text, allowed: new Map(), phrases: material };
  }

  if (key === "face") {
    const lines: string[] = [];
    if (faces) {
      const { values } = normalizeObserved(faces.vocab, inputs.features, faces.minConfidence);
      for (const [feature, atoms] of values) {
        for (const atom of atoms) {
          if (atom === faces.vocab.residual) continue;
          const spec = faces.vocab.atom(feature, atom);
          const gloss = spec?.brief ?? spec?.gloss;
          lines.push(`- ${feature}：${atom}${gloss ? `（${gloss}）` : ""}`);
        }
      }
    }
    const hitsText = inputs.hits.length > 0 ? inputs.hits.map(hitLine) : ["无（古籍里没有与这些特征相合的条文，请据实说明，不下断语）"];
    const text = [
      `【宠物】${pet_}`,
      "【识别到的特征】",
      ...(lines.length > 0 ? lines : ["无"]),
      "【可引条文】",
      ...hitsText,
      `【可用名词】毛色与相貌：${list(whitelist.featureTerms)}；雅号：${list(whitelist.titles)}；书名：${list(whitelist.books)}`,
    ].join("\n");
    return { text, allowed: citationSources(inputs.hits), phrases: [] };
  }

  const flow = key === "year" ? chart.flow.year : chart.flow.month;
  const slot = key === "year" ? "year" : "month";
  const godEntry = phrases.tenGods[flow.tenGod as keyof PhraseLibrary["tenGods"]];
  const material: string[] = [];
  if (godEntry) material.push(`${flow.tenGod}（${key === "year" ? "流年" : "流月"}）：${godEntry[slot]}`);
  for (const r of flow.relations) {
    const entry = phrases.relations[r.type as keyof PhraseLibrary["relations"]];
    if (entry) material.push(`${RELATION_WITH[r.with]}相${r.type}：${entry[r.with]}`);
  }
  const head =
    key === "year"
      ? `流年：${chart.flow.asOf.slice(0, 4)}年，干支 ${flow.ganzhi}，对日主为${flow.tenGod}`
      : `流月：干支 ${flow.ganzhi}，对日主为${flow.tenGod}`;
  const text = [
    `【宠物】${pet_}`,
    "【盘面】",
    head,
    `流支与原盘的关系：${relationsText(flow.relations)}`,
    "【推演素材】（据此重新措辞，不要逐字照抄）",
    ...material.map((m) => `- ${m}`),
    names,
    "【可引条文】无（本节不引古籍）",
  ].join("\n");
  return { text, allowed: new Map(), phrases: material };
}
