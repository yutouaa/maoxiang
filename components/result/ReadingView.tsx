import Link from "next/link";
import { memo, useEffect, useRef } from "react";
import type { LoreHit, ReadingJSON, SectionKey } from "@/lib/contracts";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import Notice from "../ui/Notice";
import BasisTag from "./BasisTag";
import { splitQuotes } from "./format";
import { SECTION_ORDER, type StreamState } from "./state";

type ReadingCopy = SpeciesCopy["result"]["reading"];

/** 小节标题：比卡片标题（解读）低一档，左边一道朱线；不用金色——金色留给正文里的古籍原文，两者挨着时才不混 */
const SECTION_TITLE = "brush-mark text-xl leading-snug tracking-[0.08em] text-paper";

/** 日期里的连字符是换行点，「2027-01-」「05」会被拆在两行：整段日期不换行 */
const DATE = /(\d{4}-\d{2}-\d{2})/;

function PlainText({ text }: { text: string }) {
  return (
    <>
      {text.split(DATE).map((s, i) =>
        i % 2 === 1 ? (
          <span key={i} className="whitespace-nowrap">
            {s}
          </span>
        ) : (
          s
        ),
      )}
    </>
  );
}

/** 带「」的文本：「」里是代码按编号插入的古籍原文，换成金色、放大一点，让人一眼看出哪句是原文（正文也是楷体，靠颜色和引号分） */
function RichText({ text }: { text: string }) {
  return (
    <>
      {splitQuotes(text).map((part, i) =>
        part.quoted ? (
          <q key={i} className="font-kai text-[1.09em] text-gold [quotes:none]">
            {part.text}
          </q>
        ) : (
          <PlainText key={i} text={part.text} />
        ),
      )}
    </>
  );
}

/**
 * 引文：收起时只是一行带箭头的文字（箭头与展开动画见 globals.css 的 .cite），展开后才出现原文面板。
 * 原文只显示服务端给的 quote，前端不拼接、不改写。
 */
function Citation({ citation, copy, entryHref }: { citation: ReadingJSON["citations"][number]; copy: ReadingCopy["cite"]; entryHref?: string }) {
  return (
    <details className="cite mt-1">
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-2 text-sm text-gold">
        <span>{copy.show}</span>
        <span className="text-paper-dim">{fill(copy.summary, { book: citation.book, layer: citation.layer })}</span>
      </summary>
      <div className="pb-2">
        <div className="rounded-(--radius-control) bg-ink-3 p-4 [overflow-wrap:anywhere]">
          <p className="text-xs tracking-[0.2em] text-paper-dim">{copy.quote}</p>
          <blockquote className="font-kai mt-1 brush-mark text-lg leading-8 text-paper" data-testid="citation-quote">
            {citation.quote}
          </blockquote>
          <p className="mt-2 text-xs leading-6 text-paper-dim">
            {copy.source}：{citation.book} · {citation.layer}
            {citation.marker ? ` · ${citation.marker}` : ""}
          </p>
          {entryHref ? (
            <Link href={entryHref} className="mt-1 flex min-h-11 items-center text-sm text-gold underline underline-offset-4">
              {copy.entry}
            </Link>
          ) : null}
        </div>
      </div>
    </details>
  );
}

/** 解读没讲到的其余命中：默认收起，只列原文与出处，不写评语。原文是服务端给的 quote，逐字 */
function MoreHits({ hits, copy, entryHref }: { hits: LoreHit[]; copy: ReadingCopy; entryHref?: (id: string) => string }) {
  return (
    <details className="cite" data-testid="more-hits">
      <summary className="flex min-h-11 cursor-pointer items-center gap-x-2 text-sm text-gold">{fill(copy.more.summary, { count: hits.length })}</summary>
      <ul className="space-y-3 pb-2">
        {hits.map((h) => (
          <li key={h.entryId} className="rounded-(--radius-control) bg-ink-3 p-3 [overflow-wrap:anywhere]">
            <blockquote className="font-kai brush-mark leading-8 text-paper">{h.quote}</blockquote>
            <p className="mt-2 text-xs leading-6 text-paper-dim">
              {h.strength === "full" ? copy.more.full : copy.more.partial} · {h.citation.book} · {h.citation.layer}
            </p>
            {entryHref ? (
              <Link href={entryHref(h.entryId)} className="mt-1 flex min-h-11 items-center text-sm text-gold underline underline-offset-4">
                {copy.cite.entry}
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** 最终版解读：分节、每块的依据标签、引文可展开（书名、来源层级、逐字原文） */
function FinalReading({ reading, hits, copy, entryHref }: { reading: ReadingJSON; hits: LoreHit[]; copy: ReadingCopy; entryHref?: (id: string) => string }) {
  const byId = new Map(reading.citations.map((c) => [c.id, c]));
  const more = hits.filter((h) => !byId.has(h.entryId));
  return (
    <div className="space-y-10">
      {reading.sections.map((section) => (
        <section key={section.key} aria-labelledby={`sec-${section.key}`}>
          <h3 id={`sec-${section.key}`} className={SECTION_TITLE}>
            {section.title}
          </h3>
          <div className="mt-3 space-y-5">
            {section.blocks.map((block, i) => (
              <div key={i}>
                {/* flex 行把标签收成它自己的高度，不吃正文行高留下的一截空白 */}
                <div className="flex">
                  <BasisTag basis={block.basis} copy={copy} />
                </div>
                <p className="reading mt-1.5" data-basis={block.basis}>
                  <RichText text={block.text} />
                </p>
                {block.citeIds.map((id) => {
                  const c = byId.get(id);
                  return c ? <Citation key={id} citation={c} copy={copy.cite} entryHref={entryHref?.(id)} /> : null;
                })}
              </div>
            ))}
            {section.key === "face" && more.length > 0 && <MoreHits hits={more} copy={copy} entryHref={entryHref} />}
          </div>
        </section>
      ))}
    </div>
  );
}

/**
 * 流式中的进度：四节排成一行，写完的金色、正在写的脉动、还没到的暗着。
 * 只是视觉辅助（aria-hidden）：读屏用户听的是 ResultView 里的 role=status 文字。
 */
function ReadingProgress({ state, copy }: { state: StreamState; copy: ReadingCopy }) {
  const activeIndex = state.activeKey ? SECTION_ORDER.indexOf(state.activeKey) : -1;
  return (
    <ol aria-hidden="true" className="reading-progress mb-6">
      {SECTION_ORDER.map((key, i) => (
        <li key={key} data-state={i < activeIndex ? "done" : i === activeIndex ? "active" : "pending"}>
          {copy.sections[key]}
        </li>
      ))}
    </ol>
  );
}

/**
 * 流式中的一节。props 都是原始值，memo 之后每个新片段只重渲染正在写的那一节，
 * 已经写完的几节不再重新切分「」、重建节点。
 */
const StreamSection = memo(function StreamSection({ id, title, text, active }: { id: SectionKey; title: string; text: string; active: boolean }) {
  return (
    <section aria-labelledby={`sec-${id}`} className="swap-in">
      <h3 id={`sec-${id}`} className={SECTION_TITLE}>
        {title}
      </h3>
      <p className={active ? "reading caret mt-3" : "reading mt-3"}>
        <RichText text={text} />
      </p>
    </section>
  );
});

/**
 * 流式中的临时展示：只有文字，没有依据标签（标签随最终的 reading 事件一起到）。
 * 文字不放进 aria-live：整段刷屏会让读屏软件没法用，进度由 ResultView 的 role=status 只报「推演中」「已完成」；
 * 这里标 aria-busy，告诉辅助技术这块还在写。
 */
function StreamingReading({ state, copy }: { state: StreamState; copy: ReadingCopy }) {
  const ref = useRef<HTMLDivElement>(null);
  const keys = SECTION_ORDER.filter((k): k is SectionKey => state.deltas[k] !== undefined);

  // reset 与 degraded 会清空已写的文字，页面随之缩短，浏览器会把滚动位置夹到新的底部，视口跳一下。
  // 让容器的高度只增不减（直到最终版把它整个替换掉），清空重来时页面长度不变
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      el.style.minHeight = `${el.offsetHeight}px`;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={ref} data-testid="reading-streaming" aria-busy="true">
      <ReadingProgress state={state} copy={copy} />
      <div className="space-y-8">
        {keys.map((key) => (
          <StreamSection key={key} id={key} title={copy.sections[key]} text={state.deltas[key] ?? ""} active={state.activeKey === key} />
        ))}
      </div>
    </div>
  );
}

/**
 * hits：本次命中的全部条文（记录里的 lore），解读没引到的在面相一节下折叠列出。
 * entryHref：给了就在每条引文里加「查看条目页」链接（古籍条目页的地址）
 * degradedNote：接在降级说明后面的一句（点数已退回）
 */
export default function ReadingView({ state, hits = [], copy, entryHref, degradedNote }: { state: StreamState; hits?: LoreHit[]; copy: ReadingCopy; entryHref?: (id: string) => string; degradedNote?: string }) {
  const { reading, degraded } = state;
  return (
    <div>
      {degraded ? (
        <Notice tone="warn" className="mb-5">
          {copy.degraded[degraded] ?? copy.degraded.default}
          {degradedNote}
        </Notice>
      ) : null}
      {reading ? (
        <>
          <p className="mb-5 text-xs tracking-[0.15em] text-paper-dim" data-testid="generated-by">
            {reading.generatedBy === "rules" ? copy.badge.rules : copy.badge.llm}
          </p>
          {/* 生成时带来的 lore 事件优先：记录里还没有 lore 时（生成时才匹配）也列得全 */}
          <FinalReading reading={reading} hits={state.lore?.hits ?? hits} copy={copy} entryHref={entryHref} />
        </>
      ) : (
        <StreamingReading state={state} copy={copy} />
      )}
    </div>
  );
}
