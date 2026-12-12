import Link from "next/link";
import type { ReadingJSON, SectionKey } from "@/lib/contracts";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import Notice from "../ui/Notice";
import BasisTag from "./BasisTag";
import { splitQuotes } from "./format";
import { SECTION_ORDER, type StreamState } from "./state";

type ReadingCopy = SpeciesCopy["result"]["reading"];

/** 带「」的文本：「」里是代码按编号插入的古籍原文，换楷体与金色，让人一眼看出哪句是原文 */
function RichText({ text }: { text: string }) {
  return (
    <>
      {splitQuotes(text).map((part, i) =>
        part.quoted ? (
          <q key={i} className="font-kai text-gold [quotes:none]">
            {part.text}
          </q>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}

function Citation({ citation, copy, entryHref }: { citation: ReadingJSON["citations"][number]; copy: ReadingCopy["cite"]; entryHref?: string }) {
  return (
    <details className="group swap-in mt-2 rounded-sm border border-(--color-line) px-3">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-gold">
        <span>{copy.show}</span>
        <span className="text-paper-dim">· {fill(copy.summary, { book: citation.book, layer: citation.layer })}</span>
      </summary>
      <div className="pb-3">
        <p className="text-xs tracking-[0.2em] text-paper-dim">{copy.quote}</p>
        <blockquote className="font-kai mt-1 border-l-2 border-cinnabar pl-3 leading-8 text-paper" data-testid="citation-quote">
          {citation.quote}
        </blockquote>
        <p className="mt-2 text-xs leading-6 text-paper-dim">
          {copy.source}：{citation.book} · {citation.layer}
          {citation.marker ? ` · ${citation.marker}` : ""}
        </p>
        {entryHref && (
          <Link href={entryHref} className="mt-1 flex min-h-11 items-center text-sm text-gold underline underline-offset-4">
            {copy.entry}
          </Link>
        )}
      </div>
    </details>
  );
}

/** 最终版解读：分节、每块的依据标签、引文可展开（书名、来源层级、逐字原文） */
function FinalReading({ reading, copy, entryHref }: { reading: ReadingJSON; copy: ReadingCopy; entryHref?: (id: string) => string }) {
  const byId = new Map(reading.citations.map((c) => [c.id, c]));
  return (
    <div className="space-y-8">
      {reading.sections.map((section) => (
        <section key={section.key} aria-labelledby={`sec-${section.key}`}>
          <h3 id={`sec-${section.key}`} className="font-kai text-xl tracking-[0.15em] text-gold">
            {section.title}
          </h3>
          <div className="mt-3 space-y-5">
            {section.blocks.map((block, i) => (
              <div key={i}>
                <BasisTag basis={block.basis} copy={copy} />
                <p className="reading mt-1" data-basis={block.basis}>
                  <RichText text={block.text} />
                </p>
                {block.citeIds.map((id) => {
                  const c = byId.get(id);
                  return c ? <Citation key={id} citation={c} copy={copy.cite} entryHref={entryHref?.(id)} /> : null;
                })}
              </div>
            ))}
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

/** 流式中的临时展示：只有文字，没有依据标签（标签随最终的 reading 事件一起到） */
function StreamingReading({ state, copy }: { state: StreamState; copy: ReadingCopy }) {
  const keys = SECTION_ORDER.filter((k): k is SectionKey => state.deltas[k] !== undefined);
  return (
    <div data-testid="reading-streaming">
      <ReadingProgress state={state} copy={copy} />
      <div className="space-y-8">
        {keys.map((key) => (
          <section key={key} aria-labelledby={`sec-${key}`} className="swap-in">
            <h3 id={`sec-${key}`} className="font-kai text-xl tracking-[0.15em] text-gold">
              {copy.sections[key]}
            </h3>
            <p className={`reading mt-3 ${state.activeKey === key ? "caret" : ""}`}>
              <RichText text={state.deltas[key] ?? ""} />
            </p>
          </section>
        ))}
      </div>
    </div>
  );
}

/** entryHref：给了就在每条引文里加「查看条目页」链接（古籍条目页的地址） */
export default function ReadingView({ state, copy, entryHref }: { state: StreamState; copy: ReadingCopy; entryHref?: (id: string) => string }) {
  const { reading, degraded } = state;
  return (
    <div>
      {degraded && (
        <Notice tone="warn" className="mb-5">
          {copy.degraded[degraded] ?? copy.degraded.default}
        </Notice>
      )}
      {reading ? (
        <>
          <p className="mb-5 text-xs tracking-[0.15em] text-paper-dim" data-testid="generated-by">
            {reading.generatedBy === "rules" ? copy.badge.rules : copy.badge.llm}
          </p>
          <FinalReading reading={reading} copy={copy} entryHref={entryHref} />
        </>
      ) : (
        <StreamingReading state={state} copy={copy} />
      )}
    </div>
  );
}
