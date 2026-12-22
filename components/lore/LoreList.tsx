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
    <div className="wide-page mt-10 grid gap-10 lg:grid-cols-[14rem_1fr] lg:gap-14">
      {/* 书与门类的目录：整页在手机上有一万多像素，先给一个跳转入口；宽屏放在左边吸顶，看到哪都能跳 */}
      <nav aria-label="按书与门类跳转" className="frame self-start px-5 py-5 lg:sticky! lg:top-24">
        <ul className="space-y-2 lg:space-y-5">
          {groups.map((g) => (
            <li key={g.book} className="flex flex-wrap items-center gap-x-5 lg:block">
              <a href={`#${bookAnchor(g.book)}`} className="font-song flex min-h-11 items-center pr-1 text-xl font-semibold text-gold underline-offset-4 hover:underline">
                《{g.book}》
              </a>
              {g.men.map((m) => (
                <a
                  key={m.men}
                  href={`#${menAnchor(g.book, m.men)}`}
                  className="flex min-h-11 items-center text-paper-dim underline-offset-4 hover:text-paper hover:underline lg:border-t lg:border-(--color-line) lg:pl-3"
                >
                  {m.men}
                </a>
              ))}
            </li>
          ))}
        </ul>
      </nav>

      <div className="min-w-0 space-y-16">
        {groups.map((g) => (
          <section key={g.book} id={bookAnchor(g.book)} aria-labelledby={`${bookAnchor(g.book)}-title`} data-testid="lore-book">
            <h2 id={`${bookAnchor(g.book)}-title`} className="flex items-baseline gap-4 text-[2rem] tracking-[0.06em] text-paper">
              <span className="-ml-[0.45em]">《{g.book}》</span>
              <span className="font-sans text-sm font-normal tracking-normal text-paper-dim">{fill(copy.groupCount, { count: g.count })}</span>
            </h2>
            {g.men.map((m) => (
              <div key={m.men} id={menAnchor(g.book, m.men)} className="mt-7">
                <h3 className="flex items-center gap-3 text-xl tracking-[0.08em] text-paper">
                  <span className="border-l-[3px] border-cinnabar pl-3 leading-snug">{m.men}</span>
                  <span className="font-sans text-sm font-normal tracking-normal text-paper-dim">{fill(copy.groupCount, { count: m.entries.length })}</span>
                </h3>
                <ul className="frame mt-4 p-[7px]">
                  {m.entries.map((e) => (
                    <li key={e.id} className="border-(--color-line) not-first:border-t">
                      <Link href={`/${species}/lore/${e.id}`} prefetch={false} data-testid="lore-item" className="lore-row">
                        {e.entry_name && <span className="font-song mb-1 block text-lg font-semibold text-gold">{e.entry_name}</span>}
                        <span className="font-kai block text-lg leading-8 text-paper">{e.quote}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
