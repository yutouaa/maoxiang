import type { ReactNode } from "react";
import type { Portrait } from "@/lib/portraits";
import { ART_CREDITS } from "../art/credits";

const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="text-gold underline decoration-(--color-line-strong) underline-offset-4 hover:decoration-gold">
    {children}
  </a>
);

/** 画面与照片的出处。照片按 CC BY 使用，作者、原图、许可与改动都要写出来；同一张原图裁成几份的只列一次 */
export default function Credits({ photos }: { photos: Portrait[] }) {
  const works = [...new Map(photos.map((p) => [p.credit.source, p.credit])).values()];
  return (
    <section id="credits" aria-labelledby="credits-title" className="scroll-mt-6">
      <h2 id="credits-title" className="border-l-[3px] border-cinnabar pl-4 text-2xl leading-snug tracking-[0.08em] text-paper">
        画面与照片的出处
      </h2>
      <div className="mt-4 space-y-4 text-[1.0625rem] leading-[1.95] text-paper">
        <p>底图取自博物馆开放的公版藏品，调浅了绢色，裁成了合适的大小。</p>
        <ul className="space-y-1 text-[0.9375rem] leading-7 text-paper-dim">
          {ART_CREDITS.map((c) => (
            <li key={c.href}>
              {c.use}：<Out href={c.href}>{c.title}</Out>，{c.holder}
            </li>
          ))}
        </ul>
        {works.length > 0 && (
          <>
            <p>默认的照片由下面几位摄影师拍摄，按知识共享许可使用。</p>
            <ul className="space-y-1 text-[0.9375rem] leading-7 text-paper-dim">
              {works.map((w) => (
                <li key={w.source}>
                  <Out href={w.source}>{w.author}</Out>，<Out href={w.licenseUrl}>{w.license}</Out>，{w.changes}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
