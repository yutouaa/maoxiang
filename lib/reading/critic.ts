// 后置校验（critic）：模型写完一节之后，先过这一关才能给用户看。
//
// 原则：盘面事实、古籍原文、专有名词都由代码给出，模型只负责措辞。所以这里不判断文笔好坏，
// 只查「有没有写出不该写的东西」：编造的干支和毛色、复述的古籍原文、红线词、武断断语、
// 对不上的书名和年份。任何一条不合格，整节作废（重试一次，仍不合格就降级到规则版）。
//
// 校验的对象是模型的原始输出（占位符还没有替换），所以代码插入的古籍引文不受红线词与白名单约束。

import type { FeatureVocabulary, LoreEntry } from "../lore";
import { assembleSection } from "./citations";
import type { ReadingPlan } from "./compose";
import type { CriticConfig } from "./critic-config";
import { splitTitles } from "./facts";
import type { PhraseLibrary, RelationType } from "./phrases";
import { findRedlines, type Redline } from "./redline";
import { NAYIN, TEN_GODS, findGanzhiPairs } from "./terms";
import { pillarsOf, type CitationSource, type PetSex, type ReadingInputs, type ReadingSectionKey } from "./types";

export type CriticRule =
  | "empty"
  | "length"
  | "truncated"
  | "format"
  | "quote_mark"
  | "emoji"
  | "latin"
  | "meta"
  | "placeholder"
  | "cite_count"
  | "quote_leak"
  | "redline"
  | "ganzhi"
  | "stem_element"
  | "nayin"
  | "ten_god"
  | "element"
  | "state_label"
  | "relation"
  | "feature"
  | "title"
  | "book"
  | "classic_claim"
  | "hedge"
  | "year"
  | "age"
  | "date"
  | "sex";

export interface CriticViolation {
  rule: CriticRule;
  /** 给开发者看的说明。可含短摘录，不含古籍原文。 */
  message: string;
}

export interface CriticResult {
  passed: boolean;
  violations: CriticViolation[];
}

export interface CriticInput {
  key: ReadingSectionKey;
  /** 模型的原始输出，占位符 〔引:编号〕 还没有替换。 */
  text: string;
  /** 本节目标字数。 */
  chars: number;
  inputs: ReadingInputs;
  plan: ReadingPlan;
  /** 本节可以引用的条文（composeSection 给出的 material.allowed）。 */
  allowed: ReadonlyMap<string, CitationSource>;
  /** 其他节已经引过的编号。 */
  used?: ReadonlySet<string>;
  /** 流式输出中途的半截文字：只查「已经写出来就再也洗不掉」的那几条，且不查末尾几个字。 */
  partial?: boolean;
}

export interface Critic {
  check(input: CriticInput): CriticResult;
}

/** 古籍条目里校验要用的字段。 */
export type CriticLoreEntry = Pick<LoreEntry, "id" | "book" | "quote" | "entry_name">;

export interface CriticData {
  config: CriticConfig;
  redline: Redline;
  vocab: FeatureVocabulary;
  phrases: PhraseLibrary;
  sexTerms: Readonly<Record<PetSex, string>>;
  /** 全部古籍条目，含被站内过滤掉的（它们的原文同样不能被复述）。 */
  lore: readonly CriticLoreEntry[];
}

/** 合法性检查用的名词全集：文字里出现全集里的词，就必须在本次白名单里。 */
interface Universe {
  grams: Map<string, string>;
  titles: string[];
  books: string[];
  featureTerms: string[];
  stateLabels: string[];
}

const MASK = "◇";
const ELEMENT_OF_STEM: Record<string, string> = {
  甲: "木", 乙: "木", 丙: "火", 丁: "火", 戊: "土", 己: "土", 庚: "金", 辛: "金", 壬: "水", 癸: "水",
};
const CN_DIGIT: Record<string, string> = {
  〇: "0", 零: "0", 一: "1", 二: "2", 三: "3", 四: "4", 五: "5", 六: "6", 七: "7", 八: "8", 九: "9",
};
const NEGATION = "无不未没非勿";
const BANNED_QUOTES = /[「」『』“”‘’"]/;
const BANNED_FORMAT = /[#*`|<>~_]|^\s*(?:[-•·]|\d+[.、)）]|[一二三四五六七八九十]+[、.])\s*/m;
const LATIN = /[A-Za-z]{2,}/;
const PLACEHOLDER = /〔引[:：]\s*([A-Za-z0-9_.-]{1,80})\s*〕/g;
const PARAGRAPH_BREAK = /\r?\n\s*\r?\n/;
const BOOK_MARK = /《([^》]*)》/g;
const SPLIT_COUNT = (s: string) => [...s].length;

/** 去掉标点与空白，全角转半角，只留文字与数字，用来比对「有没有复述原文」。 */
export function normalizeForGrams(s: string): string {
  return s.normalize("NFKC").replace(/[^\p{L}\p{N}]/gu, "");
}

/** 把允许出现的词盖掉再去找「不该出现的词」。单字词不盖：盖掉一个「金」，「金银眼」就认不出来了。 */
function maskTerms(text: string, terms: Iterable<string>): string {
  const sorted = [...new Set(terms)].filter((t) => SPLIT_COUNT(t) >= 2).sort((a, b) => b.length - a.length);
  let out = text;
  for (const t of sorted) if (out.includes(t)) out = out.split(t).join(MASK);
  return out;
}

function canonNayin(s: string): string {
  return s.replace("砂中金", "沙中金");
}

/** 一句话到此为止的标点。词不会跨过它，所以在这里截断不会把一个词劈成两半。 */
const CLAUSE_END = /[，。；：、！？,.;:!?\n]/;
/** 标点之后还没有标点的字数超过这个数，就不再等标点（避免一直等不到）。 */
const MAX_WAIT_FOR_CLAUSE = 30;

/**
 * 流式半截文字里「已经查过、可以送出」的字数（按字，不按 UTF-16 单元）。
 * 末尾 tail 个字先不算（可能是没写完的词），再往前退到最近的标点之后，
 * 否则「伤官」被截成「伤」、「细小物件」被截成「细小」，会被误判成违规词或没识别的特征。
 */
export function partialBoundary(text: string, tail: number): number {
  const chars = [...text];
  const limit = Math.max(0, chars.length - tail);
  for (let i = limit - 1; i >= 0 && limit - i <= MAX_WAIT_FOR_CLAUSE; i--) {
    if (CLAUSE_END.test(chars[i])) return i + 1;
  }
  return limit > MAX_WAIT_FOR_CLAUSE ? limit : 0;
}

export function buildUniverse(data: CriticData): Universe {
  const n = data.config.limits.quoteGram;
  const grams = new Map<string, string>();
  const titles = new Set<string>();
  const books = new Set<string>();
  for (const e of data.lore) {
    books.add(e.book);
    for (const t of splitTitles(e.entry_name)) if (SPLIT_COUNT(t) >= 2) titles.add(t);
    const chars = [...normalizeForGrams(e.quote)];
    for (let i = 0; i + n <= chars.length; i++) {
      const g = chars.slice(i, i + n).join("");
      if (!grams.has(g)) grams.set(g, e.id);
    }
  }

  const ignore = new Set(data.config.featureClaimIgnore);
  const featureTerms = new Set<string>();
  for (const f of data.vocab.spec.features) {
    for (const a of f.atoms) {
      for (const t of [a.id, ...a.aliases]) if (SPLIT_COUNT(t) >= 2 && !ignore.has(t)) featureTerms.add(t);
    }
  }

  const stateLabels = Object.values(data.phrases.seasonState).map((s) => s.label);
  return { grams, titles: [...titles], books: [...books], featureTerms: [...featureTerms], stateLabels };
}

/** 本节允许出现的干支：盘面三柱，年节加流年，月节加流月。 */
function sectionGanzhi(key: ReadingSectionKey, inputs: ReadingInputs): Set<string> {
  const { chart } = inputs;
  const set = new Set(pillarsOf(chart).map((p) => p.ganzhi));
  if (key === "year") set.add(chart.flow.year.ganzhi);
  if (key === "month") set.add(chart.flow.month.ganzhi);
  return set;
}

function sectionTenGods(key: ReadingSectionKey, inputs: ReadingInputs): Set<string> {
  const { chart } = inputs;
  const set = new Set<string>();
  for (const p of pillarsOf(chart)) if (p.tenGod) set.add(p.tenGod);
  if (key === "year") set.add(chart.flow.year.tenGod);
  if (key === "month") set.add(chart.flow.month.tenGod);
  return set;
}

function sectionRelations(key: ReadingSectionKey, inputs: ReadingInputs): Set<string> {
  const { chart } = inputs;
  if (key === "year") return new Set(chart.flow.year.relations.map((r) => r.type));
  if (key === "month") return new Set(chart.flow.month.relations.map((r) => r.type));
  return new Set();
}

const RELATION_CLAIMS: [RelationType, RegExp][] = [
  ["冲", /相冲|刑冲|冲克/g],
  ["刑", /相刑|刑冲/g],
  ["害", /相害/g],
  ["破", /相破/g],
  ["合", /六合|三合|半合|三会|合化|暗合/g],
];

function negated(text: string, index: number): boolean {
  return [...text.slice(Math.max(0, index - 2), index)].some((c) => NEGATION.includes(c));
}

function yearsIn(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/(\d{4})\s*年/g)) found.push(m[1]);
  for (const m of text.matchAll(/([〇零一二三四五六七八九]{4})\s*年/g)) {
    found.push([...m[1]].map((c) => CN_DIGIT[c]).join(""));
  }
  return found;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 建一个校验器。universe 在建立时算好，之后每节只做查找。 */
export function createCritic(data: CriticData): Critic {
  const { config } = data;
  const universe = buildUniverse(data);
  const sexTerms = Object.values(data.sexTerms);
  const stateLabelSet = new Set(universe.stateLabels);
  const bookSet = new Set(universe.books);
  // 词表里「X色」写法的颜色字（白色、黑色、黄色……）：词表里有几种就是几种，不在代码里写死
  const colorChars = [
    ...new Set(universe.featureTerms.filter((t) => /^.色$/.test(t)).map((t) => [...t][0])),
  ];
  const classicClaim = new RegExp(
    `(?:${config.classicClaimWords.map(escapeRegExp).join("|") || "(?!)"})(?:有|所)?[云曰言载说谓道]`,
  );

  function check(input: CriticInput): CriticResult {
    const violations: CriticViolation[] = [];
    const seen = new Set<string>();
    const add = (rule: CriticRule, message: string) => {
      const k = `${rule}|${message}`;
      if (seen.has(k)) return;
      seen.add(k);
      violations.push({ rule, message });
    };

    const { key, inputs, plan, allowed } = input;
    const partial = input.partial === true;
    const white = plan.whitelist;
    const petName = inputs.pet.name;

    let raw = input.text;
    // 流式时只有不可引古籍的节会边写边送：这种节里出现占位符的括号，哪怕只写了半个，也不能让它流到界面上。
    if (partial && allowed.size === 0 && /[〔〕]/.test(raw)) add("placeholder", "本节不可引古籍，却写了占位符");
    if (partial) raw = [...raw].slice(0, partialBoundary(raw, config.limits.partialTail)).join("");
    // 宠物名是用户输入，里面有什么词都不算模型的错。
    const named = petName ? raw.split(petName).join(MASK) : raw;

    // —— 占位符 ——
    const assembled = partial ? null : assembleSection(named, allowed, new Set(input.used ?? []));
    if (assembled) {
      for (const d of assembled.dropped) {
        const why =
          d.reason === "unknown_id"
            ? allowed.size === 0
              ? "本节不可引古籍，却写了占位符"
              : "编号不在本节可引条文里"
            : d.reason === "duplicate"
              ? "同一条文重复引用"
              : "占位符格式不对";
        add("placeholder", `${why}：${d.raw.slice(0, 40)}`);
      }
    }
    const body = named.replace(PLACEHOLDER, (m, id: string) => (allowed.has(id) ? "" : m));
    if (!partial && assembled && assembled.dropped.length === 0 && /[〔〕【】\[\]]/.test(body)) {
      add("placeholder", "出现多余的括号");
    }

    // —— 形式 ——
    if (!partial) {
      const size = SPLIT_COUNT(body.replace(/\s+/g, ""));
      if (size === 0) add("empty", "没有内容");
      else {
        const min = Math.ceil(input.chars * config.limits.minCharsRatio);
        const max = Math.floor(input.chars * config.limits.maxCharsRatio);
        if (size < min) add("length", `太短：${size} 字，目标 ${input.chars} 字`);
        if (size > max) add("length", `太长：${size} 字，目标 ${input.chars} 字`);
        // 没写完就被截断的文字，结尾不会是句号一类
        if (!/[。！？；…）]$/.test(body.trim()) && !/〕\s*$/.test(named.trim())) add("truncated", "结尾不是完整的句子，可能被截断");
      }
    }
    if (BANNED_QUOTES.test(body)) add("quote_mark", "正文里出现了引号");
    if (BANNED_FORMAT.test(body)) add("format", "出现标题、序号、星号或其他排版符号");
    if (/\p{Extended_Pictographic}/u.test(body)) add("emoji", "出现表情符号");
    const latin = body.match(LATIN);
    if (latin) add("latin", `出现英文：${latin[0]}`);
    for (const w of config.metaWords) if (body.includes(w)) add("meta", `露出了提示词或对话腔：${w}`);

    // —— 复述原文 ——
    {
      const chars = [...normalizeForGrams(body)];
      const n = config.limits.quoteGram;
      for (let i = 0; i + n <= chars.length; i++) {
        const id = universe.grams.get(chars.slice(i, i + n).join(""));
        if (id) {
          add("quote_leak", `复述了古籍原文（条目 ${id}）`);
          break;
        }
      }
    }

    // —— 红线词 ——
    for (const h of findRedlines(body, data.redline)) add("redline", `红线词（${h.group}）：${h.term}`);

    // —— 盘面名词：全集里的词必须在白名单里 ——
    const ganzhiOk = sectionGanzhi(key, inputs);
    for (const g of findGanzhiPairs(body)) {
      if (!ganzhiOk.has(g)) add("ganzhi", `本节盘面没有这个干支：${g}`);
    }
    const stemsOk = new Set([...ganzhiOk].map((g) => g[0]));
    for (const m of body.matchAll(/([甲乙丙丁戊己庚辛壬癸])([木火土金水])/g)) {
      const at = m.index ?? 0;
      if (m[1] === "己" && body[at - 1] === "自") continue;
      if (!stemsOk.has(m[1])) add("stem_element", `盘面没有这个天干：${m[0]}`);
      else if (ELEMENT_OF_STEM[m[1]] !== m[2]) add("stem_element", `天干与五行对不上：${m[0]}`);
    }
    const nayinOk = new Set([...white.nayin].map(canonNayin));
    for (const ny of NAYIN) {
      if (body.includes(ny) && !nayinOk.has(canonNayin(ny))) add("nayin", `盘面没有这个纳音：${ny}`);
    }
    const godsOk = sectionTenGods(key, inputs);
    for (const god of TEN_GODS) {
      if (body.includes(god) && !godsOk.has(god)) add("ten_god", `本节盘面没有这个十神：${god}`);
    }
    for (const m of body.matchAll(/([木火土金水])(旺|盛|偏旺|过旺|太旺|极旺|太过)/g)) {
      if (!white.elements.has(m[1])) add("element", `盘面里没有${m[1]}，不能说${m[0]}`);
    }
    for (const m of body.matchAll(/([木火土金水])(缺|全无|皆无)/g)) {
      if ((inputs.chart.elements[m[1]] ?? 0) > 0) add("element", `盘面里有${m[1]}，不能说${m[0]}`);
    }
    for (const label of stateLabelSet) {
      if (body.includes(label) && !white.stateLabels.has(label)) add("state_label", `月令之气与盘面不符：${label}`);
    }
    {
      const okRel = sectionRelations(key, inputs);
      for (const [type, re] of RELATION_CLAIMS) {
        for (const m of body.matchAll(re)) {
          if (negated(body, m.index ?? 0)) continue;
          if (!okRel.has(type)) add("relation", `盘面没有「${type}」的关系：${m[0]}`);
        }
      }
    }

    // —— 毛色与相貌、雅号 ——
    {
      const mentionable = new Set<string>([...white.featureTerms, ...white.titles]);
      // 已识别特征的释义（如「尾巴尖端有一点白色」）：模型换个说法描述它，不算新的断言
      const glossParts: string[] = [];
      const addAtom = (feature: string, value: string) => {
        mentionable.add(feature);
        mentionable.add(value);
        const atom = data.vocab.normalize(feature, value);
        if (atom) {
          mentionable.add(atom);
          const spec = data.vocab.atom(feature, atom);
          for (const a of spec?.aliases ?? []) mentionable.add(a);
          if (spec?.gloss) glossParts.push(spec.gloss);
        }
      };
      for (const f of inputs.features) {
        const atom = data.vocab.normalize(f.feature, f.value);
        if (atom && white.featureTerms.has(atom)) addAtom(f.feature, f.value);
      }
      for (const h of inputs.hits) {
        // 条文已相合的特征（含代码推出来的花色雅号）是提示词里给过模型的，可以提
        for (const m of h.matched) addAtom(m.feature, m.value);
        for (const u of h.unmatched) addAtom(u.feature, u.value);
      }
      // 已识别的毛色是什么颜色，对应的「X色」说法也算（纯黄的猫可以说黄色）
      for (const c of colorChars) {
        if ([...mentionable].some((t) => t.includes(c))) mentionable.add(`${c}色`);
      }
      const rest = maskTerms(body, [...mentionable, ...config.featureIdioms]);
      const flagged = new Set<string>();
      const ctx = new Set(config.titleContext);
      for (const t of universe.titles) {
        for (let at = rest.indexOf(t); at !== -1; at = rest.indexOf(t, at + 1)) {
          const long = SPLIT_COUNT(t) >= 3;
          const p1 = rest[at - 1] ?? "";
          const p2 = rest[at - 2] ?? "";
          if (long || ctx.has(p1) || (ctx.has(p2) && "作为之曰".includes(p1))) {
            add("title", `不能用这个雅号：${t}（只有强相合的条文才可用它的雅号）`);
            flagged.add(t);
            break;
          }
        }
      }
      // 三种情形不算「新的特征」：是已识别词的一部分（金丝褐里的「金丝」）；
      // 是已识别特征释义里的原话（尾尖白点的释义里有「一点白」）；
      // 全由颜色字组成，且每个颜色字都出现在已识别的词或释义里（三色的猫写「黄白黑」）。
      const known = [...mentionable];
      const gloss = glossParts.join("，");
      const tolerated = (t: string): boolean => {
        if (known.some((m) => m !== t && SPLIT_COUNT(m) >= 3 && m.includes(t))) return true;
        if (gloss.includes(t)) return true;
        return [...t].every((ch) => colorChars.includes(ch) && (gloss.includes(ch) || known.some((m) => m.includes(ch))));
      };
      for (const t of universe.featureTerms) {
        if (flagged.has(t)) continue;
        if (rest.includes(t) && !tolerated(t)) add("feature", `没有识别到这个特征：${t}`);
      }
    }

    // —— 年份、岁数、日期 ——
    for (const y of yearsIn(body)) if (!white.years.has(y)) add("year", `年份与流年不符：${y}年`);
    if (/(?:\d+|[一二三四五六七八九十百两]+)\s*(?:岁|周岁|龄)/.test(body)) add("age", "写了岁数");
    if (/\d+\s*[月日号]|[一二三四五六七八九十]{1,3}月[一二三四五六七八九十]{1,3}[日号]/.test(body)) {
      add("date", "写了具体日期");
    }

    // —— 公母 ——
    {
      const mine = data.sexTerms[inputs.pet.sex];
      for (const term of sexTerms) if (term !== mine && body.includes(term)) add("sex", `与宠物性别不符：${term}`);
    }

    // —— 段落：引文、书名、古籍口吻 ——
    if (!partial) {
      const weak = new Set(inputs.hits.filter((h) => h.strength === "partial").map((h) => h.entryId));
      const paragraphs = named.split(PARAGRAPH_BREAK).map((p) => p.trim()).filter(Boolean);
      for (const para of paragraphs) {
        const ids = [...para.matchAll(PLACEHOLDER)].map((m) => m[1]).filter((id) => allowed.has(id));
        const text = para.replace(PLACEHOLDER, "");
        if (ids.length > config.limits.maxCitesPerParagraph) {
          add("cite_count", `一段最多引 ${config.limits.maxCitesPerParagraph} 条，这段引了 ${ids.length} 条`);
        }
        const citedBooks = new Set(ids.map((id) => allowed.get(id)?.book).filter((b): b is string => !!b));

        const marks = [...text.matchAll(BOOK_MARK)].map((m) => m[1]);
        const bare = universe.books.filter((b) => text.replace(BOOK_MARK, "").includes(b));
        if (ids.length === 0) {
          if (marks.length > 0 || bare.length > 0 || classicClaim.test(text)) {
            add("classic_claim", "没有引条文，却以古籍的口吻说话或提到书名");
          }
        } else {
          for (const m of marks) {
            if (!bookSet.has(m)) add("book", `书名不在古籍里：《${m}》`);
            else if (!citedBooks.has(m)) add("book", `书名与所引条文的出处不一致：《${m}》`);
          }
          for (const b of bare) if (!citedBooks.has(b)) add("book", `书名与所引条文的出处不一致：${b}`);
          if (ids.some((id) => weak.has(id)) && !config.hedgeWords.some((w) => text.includes(w))) {
            add("hedge", "引了弱相合的条文，却没有留余地的措辞");
          }
        }
      }
    }

    return { passed: violations.length === 0, violations };
  }

  return { check };
}

/** 契约里 critic.violations 是字符串数组。 */
export function violationStrings(result: CriticResult): string[] {
  return result.violations.map((v) => `${v.rule}：${v.message}`);
}
