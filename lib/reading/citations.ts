import type { CitationSource } from "./types";

/** 引文占位符：〔引:编号〕。编号取自古籍条目的 id（字母、数字、连字符）。 */
export const PLACEHOLDER_OPEN = "〔";
export const PLACEHOLDER_CLOSE = "〕";

const OPENERS = new Set(["〔", "【", "["]);
const CLOSERS: Record<string, string> = { "〔": "〕", "【": "】", "[": "]" };
const ID_RE = /^[A-Za-z0-9_.-]{1,80}$/;
/** 看到「〔引:」之后，最多等这么多字就认定它是坏占位符。 */
const MAX_BODY = 100;

export interface DroppedPlaceholder {
  raw: string;
  reason: "unknown_id" | "duplicate" | "malformed";
}

/** 引文原样放进「」。书名由模型在引文前写（后置校验保证书名与所引条文一致），不由这里追加。 */
export function defaultRender(c: CitationSource): string {
  return `「${c.quote}」`;
}

export interface CitationReplacerOptions {
  /** 本次允许引用的条文（编号 → 条文）。 */
  allowed: ReadonlyMap<string, CitationSource>;
  /** 其他段落已经引过的编号；同一条文整篇只出现一次。 */
  used?: Set<string>;
  render?: (c: CitationSource) => string;
}

type Head = { state: "none" } | { state: "partial" } | { state: "committed"; closer: string };

/** 判断 buf 开头（从开括号起）：不是占位符 / 可能是占位符的前缀 / 已确认是占位符。 */
function classify(buf: string): Head {
  const opener = buf[0];
  if (!OPENERS.has(opener)) return { state: "none" };
  if (buf.length === 1) return { state: "partial" };
  if (buf[1] !== "引") return { state: "none" };
  if (buf.length === 2) return { state: "partial" };
  if (buf[2] !== ":" && buf[2] !== "：") return { state: "none" };
  return { state: "committed", closer: CLOSERS[opener] };
}

/**
 * 流式占位符替换器。chunk 可以在任何位置切开（包括占位符中间）；输出与一次性处理全文完全相同。
 * - 编号在允许集里：换成 `「引文」`，引文只取自数据，逐字；
 * - 编号不认识、重复引用、格式坏掉：整个占位符被丢弃，不会漏到输出里；
 * - 流结束时没写完的占位符丢弃。
 */
export class CitationReplacer {
  private buf = "";
  private readonly allowed: ReadonlyMap<string, CitationSource>;
  private readonly used: Set<string>;
  private readonly render: (c: CitationSource) => string;
  readonly cited: CitationSource[] = [];
  readonly dropped: DroppedPlaceholder[] = [];

  constructor(options: CitationReplacerOptions) {
    this.allowed = options.allowed;
    this.used = options.used ?? new Set<string>();
    this.render = options.render ?? defaultRender;
  }

  push(chunk: string): string {
    this.buf += chunk;
    return this.drain(false);
  }

  flush(): string {
    return this.drain(true);
  }

  private drain(final: boolean): string {
    let out = "";
    for (;;) {
      let i = -1;
      for (let k = 0; k < this.buf.length; k++) {
        if (OPENERS.has(this.buf[k])) {
          i = k;
          break;
        }
      }
      if (i === -1) {
        out += this.buf;
        this.buf = "";
        return out;
      }
      out += this.buf.slice(0, i);
      this.buf = this.buf.slice(i);
      const head = classify(this.buf);

      if (head.state === "none") {
        out += this.buf[0];
        this.buf = this.buf.slice(1);
        continue;
      }
      if (head.state === "partial") {
        if (!final) return out;
        // 流结束时只剩半个开头：「〔」原样输出，「〔引」是占位符的开头，丢弃。
        if (this.buf.length === 1) out += this.buf;
        else this.dropped.push({ raw: this.buf, reason: "malformed" });
        this.buf = "";
        return out;
      }
      // committed：只看前缀之后的 MAX_BODY+1 个字里有没有结束括号，决定只取决于这段内容，
      // 所以不论 chunk 怎么切，结果都和一次性处理全文相同。
      const win = this.buf.slice(3, 3 + MAX_BODY + 1);
      const rel = win.indexOf(head.closer);
      if (rel === -1) {
        if (win.length < MAX_BODY + 1 && !final) return out;
        const cut = Math.min(this.buf.length, 3 + MAX_BODY);
        this.dropped.push({ raw: this.buf.slice(0, cut), reason: "malformed" });
        this.buf = this.buf.slice(cut);
        continue;
      }
      const close = 3 + rel;
      const raw = this.buf.slice(0, close + 1);
      const id = this.buf.slice(3, close).trim();
      this.buf = this.buf.slice(close + 1);
      const src = ID_RE.test(id) ? this.allowed.get(id) : undefined;
      if (!src) this.dropped.push({ raw, reason: ID_RE.test(id) ? "unknown_id" : "malformed" });
      else if (this.used.has(id)) this.dropped.push({ raw, reason: "duplicate" });
      else {
        this.used.add(id);
        this.cited.push(src);
        out += this.render(src);
      }
    }
  }
}

export interface ReadingBlock {
  text: string;
  basis: "classic" | "derived";
  citeIds: string[];
}

export interface AssembledSection {
  blocks: ReadingBlock[];
  citations: CitationSource[];
  dropped: DroppedPlaceholder[];
}

/** 引文后面直接接着这些字时还是同一句话（「…」的说法、「…」之类），不插句号 */
const SAME_SENTENCE = /^[的之等者也矣云]/;

/**
 * 古籍原文多不带末尾标点，「…」后面直接接评语会粘成一句。代码插进去的引文后面紧跟着正文时补一个句号；
 * 只动引文外面，原文一个字不改。
 */
export function punctuateAfterQuotes(text: string, quoted: readonly string[]): string {
  let out = text;
  for (const q of quoted) {
    const at = out.indexOf(q);
    if (at < 0 || /[。！？!?…]」$/.test(q)) continue;
    const next = out.slice(at + q.length);
    if (/^\p{Script=Han}/u.test(next) && !SAME_SENTENCE.test(next)) out = `${out.slice(0, at + q.length)}。${next}`;
  }
  return out;
}

/**
 * 把模型写的整段原文（含占位符）拆成文本块并替换引文。段落以空行分隔；
 * 有引文的块依据是「古籍」，没有的只能是「推演」。
 */
export function assembleSection(
  rawText: string,
  allowed: ReadonlyMap<string, CitationSource>,
  used: Set<string> = new Set<string>(),
  render?: (c: CitationSource) => string,
): AssembledSection {
  const blocks: ReadingBlock[] = [];
  const citations: CitationSource[] = [];
  const dropped: DroppedPlaceholder[] = [];
  for (const para of rawText.split(/\r?\n\s*\r?\n/)) {
    const replacer = new CitationReplacer({ allowed, used, render });
    const replaced = (replacer.push(para.trim()) + replacer.flush()).trim();
    const text = punctuateAfterQuotes(replaced, replacer.cited.map(render ?? defaultRender));
    dropped.push(...replacer.dropped);
    if (text.length === 0) continue;
    const citeIds = replacer.cited.map((c) => c.id);
    citations.push(...replacer.cited);
    blocks.push({ text, basis: citeIds.length > 0 ? "classic" : "derived", citeIds });
  }
  return { blocks, citations, dropped };
}
