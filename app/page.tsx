import Link from "next/link";
import { listCopySpecies, loadCopy } from "@/components/copy/load";
import { SITE_NAME, SITE_SLOGAN } from "@/components/site";
import Divider from "@/components/ui/Divider";
import PageShell from "@/components/ui/PageShell";

/** 品牌页：站名与一句话，按已登记的物种列出入口。加新物种只需补 species/<id>/copy.json */
export default function Home() {
  const entries = listCopySpecies().flatMap((id) => {
    const copy = loadCopy(id);
    return copy ? [{ id, copy }] : [];
  });
  const sources = [...new Set(entries.flatMap((e) => e.copy.home.sources))];

  return (
    <PageShell>
      <section className="reveal pt-10">
        <p className="text-xs tracking-[0.5em] text-gold">{SITE_SLOGAN}</p>
        <h1 className="font-kai mt-6 text-6xl leading-tight text-paper">{SITE_NAME}</h1>
        <p className="mt-6 leading-9 text-paper-dim">
          为你的宠物排年、月、日三柱，观面相毛色，再引古籍为据写成解读。每一句都注明依据，仅供娱乐。
        </p>
      </section>

      <Divider glyph="◆" className="my-10" />

      <nav aria-label="选择物种">
        <ul>
          {entries.map(({ id, copy }, i) => (
            <li key={id}>
              <Link
                href={`/${id}`}
                className="group reveal flex items-baseline gap-5 border-b border-(--color-line) py-6 transition-colors hover:bg-ink-2 focus-visible:bg-ink-2"
                style={{ animationDelay: `${0.1 + i * 0.08}s` }}
              >
                <span aria-hidden="true" className="font-kai text-2xl text-cinnabar-text">
                  {["壹", "贰", "叁", "肆"][i] ?? "·"}
                </span>
                <span className="flex-1">
                  <span className="font-kai block text-3xl text-paper transition-transform duration-300 group-hover:translate-x-1">
                    {copy.home.enter}
                  </span>
                  <span className="mt-2 block text-sm leading-7 text-paper-dim">{copy.home.desc}</span>
                </span>
                <span aria-hidden="true" className="font-kai text-lg text-paper-dim group-hover:text-cinnabar-text">
                  →
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {sources.length > 0 && (
        <p className="mt-10 text-sm tracking-[0.15em] text-paper-dim">
          <span className="text-gold">古籍为据</span>
          <span className="mx-3" aria-hidden="true">
            ·
          </span>
          {sources.join("　")}
        </p>
      )}
    </PageShell>
  );
}
