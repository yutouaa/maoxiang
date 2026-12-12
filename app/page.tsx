import type { CSSProperties } from "react";
import Link from "next/link";
import { listCopySpecies, loadCopy } from "@/components/copy/load";
import HomeBackdrop from "@/components/home/HomeBackdrop";
import LoreMarquee, { type MarqueeQuote } from "@/components/home/LoreMarquee";
import { loadDisplayLore } from "@/components/lore/load";
import { SITE_NAME, SITE_PICK, SITE_SLOGAN, SITE_STEPS } from "@/components/site";
import { LinkButton } from "@/components/ui/Button";
import PageShell from "@/components/ui/PageShell";

const MARQUEE_MAX = 10;
const MARQUEE_QUOTE_MAX_CHARS = 26;

/** 从各物种的古籍展示集里均匀挑几句短原文（逐字，不改动），给首页的滚动条用 */
function pickQuotes(species: string[]): MarqueeQuote[] {
  const out: MarqueeQuote[] = [];
  for (const id of species) {
    const index = loadDisplayLore(id);
    if (!index) continue;
    const short = index.entries.filter((e) => [...e.quote].length <= MARQUEE_QUOTE_MAX_CHARS);
    const step = Math.max(1, Math.floor(short.length / MARQUEE_MAX));
    for (let i = 0; i < short.length && out.length < MARQUEE_MAX; i += step) out.push({ book: short[i].book, quote: short[i].quote });
  }
  return out;
}

/** 品牌页：站名与一句话，按已登记的物种列出入口。加新物种只需补 species/<id>/copy.json */
export default function Home() {
  const entries = listCopySpecies().flatMap((id) => {
    const copy = loadCopy(id);
    return copy ? [{ id, copy }] : [];
  });
  const sources = [...new Set(entries.flatMap((e) => e.copy.home.sources))];
  const quotes = pickQuotes(entries.map((e) => e.id));
  const only = entries.length === 1 ? entries[0] : null;

  return (
    <PageShell>
      <HomeBackdrop />

      <section className="pt-8 text-center">
        <p className="hero-track text-xs tracking-[0.5em] text-gold">{SITE_SLOGAN}</p>
        <h1 className="hero-title font-kai mt-7 text-7xl leading-tight tracking-[0.12em] sm:text-8xl">
          <span className="foil-text">{SITE_NAME}</span>
        </h1>
        <p className="reveal mx-auto mt-7 max-w-md leading-9 text-paper-dim" style={{ "--i": 4 } as CSSProperties}>
          为你的宠物排年、月、日三柱，观面相毛色，再引古籍为据写成解读。每一句都注明依据，仅供娱乐。
        </p>
        <div className="reveal mt-9 flex flex-col items-center gap-4" style={{ "--i": 6 } as CSSProperties}>
          <LinkButton href={only ? `/${only.id}` : "#species"} sheen className="min-w-56">
            {only ? only.copy.home.enter : SITE_PICK}
          </LinkButton>
          {only && <p className="max-w-sm text-sm leading-7 text-paper-dim">{only.copy.home.desc}</p>}
        </div>
      </section>

      <section className="reveal mt-12" style={{ "--i": 8 } as CSSProperties} aria-label="古籍为据">
        <LoreMarquee quotes={quotes} />
        {sources.length > 0 && (
          <p className="mt-4 text-center text-sm tracking-[0.15em] text-paper-dim">
            <span className="text-gold">古籍为据</span>
            <span className="mx-3" aria-hidden="true">
              ·
            </span>
            {sources.join("　")}
          </p>
        )}
      </section>

      <section className="mt-14" aria-labelledby="how-title">
        <h2 id="how-title" className="font-kai text-center text-sm tracking-[0.5em] text-gold">
          三步成盘
        </h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-3">
          {SITE_STEPS.map((s) => (
            <li key={s.n} className="scroll-reveal card-hover rounded-sm border border-(--color-line) bg-ink-2/80 p-5">
              <span aria-hidden="true" className="font-kai block text-3xl text-cinnabar-text">
                {s.n}
              </span>
              <strong className="font-kai mt-2 block text-lg font-normal tracking-[0.1em] text-paper">{s.title}</strong>
              <span className="mt-2 block text-sm leading-7 text-paper-dim">{s.body}</span>
            </li>
          ))}
        </ol>
      </section>

      {!only && (
        <nav id="species" aria-label="选择物种" className="mt-14">
          <ul className="space-y-4">
            {entries.map(({ id, copy }, i) => (
              <li key={id} className="scroll-reveal">
                <Link
                  href={`/${id}`}
                  className="group card-hover flex items-baseline gap-5 rounded-sm border border-(--color-line) bg-ink-2/80 p-6"
                >
                  <span aria-hidden="true" className="font-kai text-2xl text-cinnabar-text">
                    {["壹", "贰", "叁", "肆"][i] ?? "·"}
                  </span>
                  <span className="flex-1">
                    <span className="font-kai block text-3xl text-paper transition-transform duration-300 ease-ink group-hover:translate-x-1">
                      {copy.home.enter}
                    </span>
                    <span className="mt-2 block text-sm leading-7 text-paper-dim">{copy.home.desc}</span>
                  </span>
                  <span aria-hidden="true" className="font-kai text-lg text-paper-dim transition-colors group-hover:text-cinnabar-text">
                    →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </PageShell>
  );
}
