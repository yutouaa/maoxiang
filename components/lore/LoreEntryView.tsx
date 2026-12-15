import Link from "next/link";
import type { LoreEntry, LoreIndex } from "@/lib/lore";
import type { SpeciesCopy } from "../copy/schema";
import Chip from "../ui/Chip";
import Divider from "../ui/Divider";
import { bookAnchor, entryTitle, menAnchor } from "./load";

type LoreCopy = SpeciesCopy["lore"];

/**
 * 单条古籍条目：逐字原文加出处。原文取 quote 字段，原样输出，不做任何拼接或改写。
 * 相关条文只链到展示集里有的（被隐藏的条目不会出现在链接里）。
 */
export default function LoreEntryView({ species, entry, index, copy }: { species: string; entry: LoreEntry; index: LoreIndex; copy: LoreCopy }) {
  const f = copy.fields;
  const related = (entry.related_ids ?? []).map((id) => index.byId.get(id)).filter((e): e is LoreEntry => !!e);
  const rows: Array<[string, string]> = [
    [f.book, `《${entry.book}》`],
    [f.juan, entry.juan],
    [f.men, entry.men],
    [f.layer, entry.source_layer],
  ];
  if (entry.source_marker) rows.push([f.marker, entry.source_marker]);
  if (entry.cited_book) rows.push([f.cited, `《${entry.cited_book}》`]);

  const crumbs: Array<[label: string, href: string]> = [
    [copy.title, `/${species}/lore`],
    [`《${entry.book}》`, `/${species}/lore#${bookAnchor(entry.book)}`],
    [entry.men, `/${species}/lore#${menAnchor(entry.book, entry.men)}`],
  ];

  return (
    <article>
      <header className="reveal pt-2">
        {/* 面包屑：古籍条文 / 书 / 门类，后两级跳到总表里对应的分组 */}
        <nav aria-label="面包屑">
          <ol className="crumbs flex flex-wrap items-center text-sm tracking-[0.1em]">
            {crumbs.map(([label, href]) => (
              <li key={href}>
                <Link href={href} className="flex min-h-11 items-center text-paper-dim underline-offset-4 hover:text-paper hover:underline">
                  {label}
                </Link>
              </li>
            ))}
          </ol>
        </nav>
        {/* 标题多半带顿号逗号：keep-all 让它按语段断行（衔花朵、/麝香騟妲己），不在词中间断；wrap-anywhere 兜底，没有标点的长标题照样能折 */}
        <h1 className="font-kai mt-1 text-3xl tracking-[0.12em] break-keep wrap-anywhere text-balance text-paper sm:text-4xl">{entryTitle(entry)}</h1>
      </header>

      <figure className="mt-8">
        <figcaption className="text-sm text-paper-dim">{f.quote}</figcaption>
        <blockquote data-testid="lore-quote" className="font-kai mt-2 border-l-2 border-cinnabar pl-4 text-xl leading-9 text-balance text-paper">
          {entry.quote}
        </blockquote>
      </figure>

      <dl className="mt-8 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-[0.95rem] leading-7">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-paper-dim">{k}</dt>
            <dd className="text-paper">{v}</dd>
          </div>
        ))}
      </dl>

      {entry.conditions.length > 0 && (
        <section aria-labelledby="lore-features" className="mt-8">
          <h2 id="lore-features" className="font-kai text-lg tracking-[0.1em] text-gold">
            {f.features}
          </h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {entry.conditions.map((c) => (
              <li key={`${c.feature}:${c.value}`}>
                <Chip>
                  {c.feature}：{c.value}
                </Chip>
              </li>
            ))}
          </ul>
        </section>
      )}

      {related.length > 0 && (
        <section aria-labelledby="lore-related" className="mt-8">
          <h2 id="lore-related" className="font-kai text-lg tracking-[0.1em] text-gold">
            {f.related}
          </h2>
          <ul className="mt-2">
            {related.map((r) => (
              <li key={r.id}>
                <Link href={`/${species}/lore/${r.id}`} className="flex min-h-11 items-center text-paper underline underline-offset-4">
                  {entryTitle(r)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Divider glyph="◆" className="my-8" />
      <nav aria-label={copy.title} className="flex flex-wrap gap-x-6">
        <Link href={`/${species}/lore`} className="flex min-h-11 items-center text-gold underline underline-offset-4">
          {copy.back}
        </Link>
        <Link href={`/${species}`} className="flex min-h-11 items-center text-gold underline underline-offset-4">
          {copy.detailBack}
        </Link>
      </nav>
    </article>
  );
}
