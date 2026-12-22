import Link from "next/link";
import type { LoreEntry, LoreIndex } from "@/lib/lore";
import type { SpeciesCopy } from "../copy/schema";
import Chip from "../ui/Chip";
import { LinkButton } from "../ui/Button";
import PageHead from "../ui/PageHead";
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
      <PageHead
        // 标题多半带顿号逗号：keep-all 让它按语段断行（衔花朵、/麝香騟妲己），不在词中间断；wrap-anywhere 兜底，没有标点的长标题照样能折
        title={<span className="break-keep wrap-anywhere">{entryTitle(entry)}</span>}
        before={
          // 面包屑：古籍条文 / 书 / 门类，后两级跳到总表里对应的分组
          <nav aria-label="面包屑" className="-mt-3 mb-1">
            <ol className="crumbs flex flex-wrap items-center text-sm tracking-[0.06em]">
              {crumbs.map(([label, href]) => (
                <li key={href}>
                  <Link href={href} className="flex min-h-11 items-center text-paper-dim underline-offset-4 hover:text-paper hover:underline">
                    {label}
                  </Link>
                </li>
              ))}
            </ol>
          </nav>
        }
      />

      {/* 书页：原文竖排，一列一道朱线；列高固定，最长的一条（57 字）在最窄的手机上也放得下 */}
      <figure className="frame frame-corners reveal mt-10 px-6 py-8 sm:mt-12 sm:px-10 sm:py-10">
        <figcaption className="sr-only">{f.quote}</figcaption>
        <blockquote data-testid="lore-quote" data-short={[...entry.quote].length <= 10} className="leaf">
          {entry.quote}
        </blockquote>
      </figure>

      <dl className="mt-10 grid grid-cols-[max-content_1fr] text-base leading-7">
        {rows.map(([k, v]) => (
          <div key={k} className="col-span-2 grid grid-cols-subgrid gap-x-8 border-b border-(--color-line) py-3">
            <dt className="font-song font-semibold tracking-[0.08em] text-paper-dim">{k}</dt>
            <dd className="text-paper">{v}</dd>
          </div>
        ))}
      </dl>

      {entry.conditions.length > 0 && (
        <section aria-labelledby="lore-features" className="mt-10">
          <h2 id="lore-features" className="text-xl tracking-[0.08em] text-paper">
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
        <section aria-labelledby="lore-related" className="mt-10">
          <h2 id="lore-related" className="text-xl tracking-[0.08em] text-paper">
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

      <nav aria-label={copy.title} className="mt-12 flex flex-wrap gap-4">
        <LinkButton href={`/${species}`}>{copy.detailBack}</LinkButton>
        <LinkButton href={`/${species}/lore`} variant="secondary">
          {copy.back}
        </LinkButton>
      </nav>
    </article>
  );
}
