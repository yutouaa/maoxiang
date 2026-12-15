import Link from "next/link";
import type { LoreIndex } from "@/lib/lore";
import type { SpeciesCopy } from "../copy/schema";
import { fill } from "../copy/fill";
import { bookAnchor, groupLore, menAnchor } from "./load";

type LoreCopy = SpeciesCopy["lore"];

/**
 * 古籍条文总表：按书、再按门类分组。每条显示逐字原文（有名号的先写名号），点进去看条目页。
 * 链接的名字就取可见的名号与原文，不另加 aria-label（WCAG 2.5.3）。没有名号的条目只显示原文一遍，不再把原文开头当标题重复一次。
 * 只用 lib/lore 的展示集，所以隐藏与贬义的条文这里一条也没有。
 * 全是服务端组件，没有客户端脚本。整页约 500 个节点，不用 content-visibility：实测整页重排约 1 ms，省不下什么，还会裁掉焦点环。
 * 行链接关掉预取：一百多个链接进入视口就各预取一份条目页，读者最多点开几条。
 */
export default function LoreList({ species, index, copy }: { species: string; index: LoreIndex; copy: LoreCopy }) {
  const groups = groupLore(index);
  return (
    <>
      {/* 书与门类的目录：整页在手机上有一万多像素，先给一个跳转入口 */}
      <nav aria-label="按书与门类跳转" className="mt-8 border-y border-(--color-line) py-2">
        <ul>
          {groups.map((g) => (
            <li key={g.book} className="flex flex-wrap items-center gap-x-5">
              <a href={`#${bookAnchor(g.book)}`} className="font-kai flex min-h-11 items-center pr-1 text-lg text-gold underline-offset-4 hover:underline">
                《{g.book}》
              </a>
              {g.men.map((m) => (
                <a
                  key={m.men}
                  href={`#${menAnchor(g.book, m.men)}`}
                  className="flex min-h-11 items-center text-paper-dim underline-offset-4 hover:text-paper hover:underline"
                >
                  {m.men}
                </a>
              ))}
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-12 space-y-14">
        {groups.map((g) => (
          <section key={g.book} id={bookAnchor(g.book)} aria-labelledby={`${bookAnchor(g.book)}-title`} data-testid="lore-book">
            <h2 id={`${bookAnchor(g.book)}-title`} className="font-kai flex items-baseline justify-between gap-3 text-2xl tracking-[0.12em] text-gold">
              <span>《{g.book}》</span>
              <span className="text-sm tracking-normal text-paper-dim">{fill(copy.groupCount, { count: g.count })}</span>
            </h2>
            {g.men.map((m) => (
              <div key={m.men} id={menAnchor(g.book, m.men)} className="mt-6">
                <h3 className="font-kai flex items-baseline justify-between gap-3 text-lg tracking-[0.1em] text-paper">
                  <span>{m.men}</span>
                  <span className="text-sm tracking-normal text-paper-dim">{fill(copy.groupCount, { count: m.entries.length })}</span>
                </h3>
                <ul className="mt-2 divide-y divide-(--color-line) border-y border-(--color-line)">
                  {m.entries.map((e) => (
                    <li key={e.id}>
                      <Link href={`/${species}/lore/${e.id}`} prefetch={false} data-testid="lore-item" className="lore-row">
                        {e.entry_name ? (
                          <>
                            <span className="font-kai block text-lg text-paper">{e.entry_name}</span>
                            <span className="mt-1 block leading-7 text-paper-dim">{e.quote}</span>
                          </>
                        ) : (
                          <span className="block leading-7 text-paper">{e.quote}</span>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ))}
      </div>
    </>
  );
}
