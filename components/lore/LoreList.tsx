import Link from "next/link";
import type { LoreIndex } from "@/lib/lore";
import type { SpeciesCopy } from "../copy/schema";
import { fill } from "../copy/fill";
import { entryTitle, groupLore } from "./load";

type LoreCopy = SpeciesCopy["lore"];

/**
 * 古籍条文总表：按书、再按门类分组。每条显示标题与逐字原文，点进去看条目页。链接的名字就取可见的标题与原文，不另加 aria-label（WCAG 2.5.3）。
 * 只用 lib/lore 的展示集，所以隐藏与贬义的条文这里一条也没有。
 */
export default function LoreList({ species, index, copy }: { species: string; index: LoreIndex; copy: LoreCopy }) {
  const groups = groupLore(index);
  return (
    <div className="space-y-12">
      {groups.map((g) => (
        <section key={g.book} aria-labelledby={`book-${g.book}`} data-testid="lore-book">
          <h2 id={`book-${g.book}`} className="font-kai flex items-baseline justify-between gap-3 text-2xl tracking-[0.12em] text-gold">
            <span>《{g.book}》</span>
            <span className="text-sm tracking-normal text-paper-dim">{fill(copy.groupCount, { count: g.count })}</span>
          </h2>
          {g.men.map((m) => (
            <div key={m.men} className="mt-5">
              <h3 className="text-sm tracking-[0.15em] text-paper-dim">{m.men}</h3>
              <ul className="mt-2 divide-y divide-(--color-line) border-y border-(--color-line)">
                {m.entries.map((e) => (
                  <li key={e.id}>
                    <Link
                      href={`/${species}/lore/${e.id}`}
                      data-testid="lore-item"
                      className="block border-l-2 border-transparent py-3 pl-1 underline-offset-4 transition-[background-color,border-color,padding] duration-300 ease-ink hover:border-cinnabar hover:bg-ink-2 hover:pl-3 focus-visible:border-cinnabar focus-visible:bg-ink-2 focus-visible:pl-3"
                    >
                      <span className="font-kai block text-lg text-paper">{entryTitle(e)}</span>
                      <span className="mt-1 block leading-7 text-paper-dim">{e.quote}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
