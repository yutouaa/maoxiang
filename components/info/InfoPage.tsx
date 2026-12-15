import Link from "next/link";
import Divider from "../ui/Divider";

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
}: {
  title: string;
  lead: string;
  sections: InfoSectionData[];
  backHref?: string;
  backLabel?: string;
  tocLabel?: string;
}) {
  const showToc = sections.length > 3 && sections.every((s) => s.id);
  return (
    <article>
      <header className="reveal pt-6">
        <h1 className="font-kai text-4xl tracking-[0.15em] text-balance text-paper">{title}</h1>
        <p className="mt-4 leading-8 text-pretty text-paper-dim">{lead}</p>
      </header>

      {showToc && (
        <nav aria-label={tocLabel} className="mt-6">
          <ol className="grid grid-cols-2 gap-x-5 text-[0.95rem] sm:grid-cols-3">
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="flex min-h-11 items-center text-paper-dim underline-offset-4 hover:text-paper hover:underline">
                  {s.heading}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      )}

      <Divider glyph="◆" className="my-8" />

      <div className="space-y-9">
        {sections.map((s, i) => {
          const headingId = `${s.id ?? `s${i + 1}`}-title`;
          return (
            <section key={s.id ?? i} id={s.id} aria-labelledby={headingId} className="scroll-mt-6">
              <h2 id={headingId} className="font-kai text-xl tracking-[0.12em] text-balance text-gold">
                {s.heading}
              </h2>
              <div className="mt-3 space-y-3 leading-8 text-pretty text-paper">
                {s.paragraphs.map((p, j) => (
                  <p key={j}>{p}</p>
                ))}
              </div>
            </section>
          );
        })}
      </div>

      {backHref && backLabel && (
        <p className="mt-10">
          <Link href={backHref} className="inline-flex min-h-11 items-center text-gold underline underline-offset-4">
            {backLabel}
          </Link>
        </p>
      )}
    </article>
  );
}
