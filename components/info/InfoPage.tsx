import Link from "next/link";
import type { ReactNode } from "react";
import { LinkButton } from "../ui/Button";
import Clauses from "../ui/Clauses";
import PageHead from "../ui/PageHead";

export interface InfoSectionData {
  /** 页内锚点，只在需要目录时给 */
  id?: string;
  heading: string;
  paragraphs: string[];
}

/**
 * 信息页的通用版式：标题、导语、若干章节。纯静态文本，没有交互，不放运营方信息字段。
 * 章节多于三个时在页首给一份目录，键盘与读屏都能直接跳到某一节。
 */
export default function InfoPage({
  title,
  lead,
  sections,
  backHref,
  backLabel,
  tocLabel = "本页目录",
  children,
}: {
  title: string;
  lead: string;
  sections: InfoSectionData[];
  backHref?: string;
  backLabel?: string;
  tocLabel?: string;
  /** 接在章节后面的内容，如出处 */
  children?: ReactNode;
}) {
  const showToc = sections.length > 3 && sections.every((s) => s.id);
  return (
    <article>
      <PageHead title={title}>
        <p className="measure mt-4 text-paper-dim">
          <Clauses text={lead} />
        </p>
      </PageHead>

      {showToc && (
        <nav aria-label={tocLabel} className="frame mt-10 px-6 py-4 sm:px-8 sm:py-5">
          <ol className="grid grid-cols-2 gap-x-5 text-body sm:grid-cols-3">
            {sections.map((s) => (
              <li key={s.id}>
                {/* 用 Link 不用 <a>，原因见 LoreList 的目录 */}
                <Link href={`#${s.id}`} className="font-song flex min-h-11 items-center font-semibold text-gold underline-offset-4 hover:underline">
                  {s.heading}
                </Link>
              </li>
            ))}
          </ol>
        </nav>
      )}

      <div className="mt-12 space-y-12">
        {sections.map((s, i) => {
          const headingId = `${s.id ?? `s${i + 1}`}-title`;
          return (
            <section key={s.id ?? i} id={s.id} aria-labelledby={headingId} className="scroll-mt-6">
              <h2 id={headingId} className="brush-mark text-card text-paper">
                <Clauses text={s.heading} />
              </h2>
              <div className="measure mt-3 space-y-4 text-read text-pretty text-paper">
                {s.paragraphs.map((p, j) => (
                  <p key={j}>{p}</p>
                ))}
              </div>
            </section>
          );
        })}
        {children}
      </div>

      {backHref && backLabel && (
        <p className="mt-14">
          <LinkButton href={backHref}>{backLabel}</LinkButton>
        </p>
      )}
    </article>
  );
}
