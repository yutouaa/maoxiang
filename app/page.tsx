import type { CSSProperties, ReactNode } from "react";
import type { Metadata, ResolvingMetadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import PetPortrait from "@/components/art/PetPortrait";
import PetSwapNote from "@/components/art/PetSwapNote";
import ScrollArt from "@/components/art/ScrollArt";
import { listCopySpecies, loadCopy } from "@/components/copy/load";
import { FigurePicture, PillarsPicture, QuotePicture } from "@/components/home/StepPictures";
import HepanEntry from "@/components/hepan/HepanEntry";
import QuizEntry from "@/components/quiz/QuizEntry";
import { loadDisplayLore } from "@/components/lore/load";
import { SITE_CLOSING, SITE_NAME, SITE_PICK, SITE_SLOGAN, SITE_STEPS } from "@/components/site";
import { LinkButton } from "@/components/ui/Button";
import PageShell from "@/components/ui/PageShell";
import Seal from "@/components/ui/Seal";
import { buildBrandShareMetadata } from "@/lib/card/brand-meta";
import { resolveOrigin } from "@/lib/card/origin";
import { loadPortraits, toPicture } from "@/lib/portraits";

/**
 * 分享预览（微信、飞书等读 og:image 的爬虫）：图是品牌图，不属于任何物种。
 * 绝对地址与结果页同一套（SITE_URL 优先，否则取请求的 Host），所以要读请求头：首页因此由静态变成按请求渲染，这是有意的取舍。
 * title、description、siteName、locale 从根布局解析后的元数据里取，不在这里重复写一遍。
 */
export async function generateMetadata(_props: unknown, parent: ResolvingMetadata): Promise<Metadata> {
  const { openGraph } = await parent;
  return buildBrandShareMetadata({
    origin: resolveOrigin(await headers()),
    title: openGraph?.title.absolute ?? SITE_NAME,
    description: openGraph?.description,
    siteName: openGraph?.siteName,
    locale: openGraph?.locale,
  });
}

/** 首屏介绍 */
const INTRO = "为你的宠物排年、月、日三柱，观面相毛色，再引古籍为据写成解读。每一句都注明依据，仅供娱乐。";

/** 中文没有词间空格：按标点断成子句，换行只发生在子句之间，不把「古籍」「面相」从中间劈开。文字本身一字不改 */
function Clauses({ text }: { text: string }) {
  return text.split(/(?<=[，。])/).map((c) => (
    <span key={c} className="inline-block">
      {c}
    </span>
  ));
}

interface Quote {
  book: string;
  quote: string;
}

const QUOTES_MAX = 7;
/** 一句占一列，竖排放得下的字数 */
const QUOTE_MAX_CHARS = 12;
/** 第三步的小图矮一些，只放得下更短的 */
const PICTURE_QUOTE_MAX_CHARS = 8;

/** 从各物种的古籍展示集里均匀挑几句短的吉语原文（逐字，不改动），竖排在首页的书页里 */
function pickQuotes(species: string[]): Quote[] {
  const short = species.flatMap((id) => (loadDisplayLore(id)?.entries ?? []).filter((e) => e.polarity === "褒" && [...e.quote].length >= 6 && [...e.quote].length <= QUOTE_MAX_CHARS));
  const step = Math.max(1, Math.floor(short.length / QUOTES_MAX));
  return short
    .filter((_, i) => i % step === 0)
    .slice(0, QUOTES_MAX)
    .map(({ book, quote }) => ({ book, quote }));
}

/** 品牌页：站名与一句话，按已登记的物种列出入口。加新物种只需补 species/<id>/copy.json */
export default async function Home() {
  const entries = listCopySpecies().flatMap((id) => {
    const copy = loadCopy(id);
    return copy ? [{ id, copy }] : [];
  });
  const sources = [...new Set(entries.flatMap((e) => e.copy.home.sources))];
  const quotes = pickQuotes(entries.map((e) => e.id));
  const only = entries.length === 1 ? entries[0] : null;
  const portraits = entries.length > 0 ? loadPortraits(entries[0].id) : null;
  const start = { href: only ? `/${only.id}` : "#species", label: only ? only.copy.home.enter : SITE_PICK };
  const pictures: ReactNode[] = [
    <PillarsPicture key="pillars" />,
    <FigurePicture key="figure" species={entries[0]?.id} portrait={portraits && toPicture(portraits.window)} />,
    <QuotePicture key="quote" quotes={quotes.map((q) => q.quote).filter((q) => [...q].length <= PICTURE_QUOTE_MAX_CHARS).slice(0, 3)} />,
  ];

  return (
    <PageShell bleed species={only?.id} speciesLabel={only?.copy.name}>
      <section className="hero">
        <ScrollArt priority>
          <PetPortrait species={entries[0]?.id} portrait={portraits && toPicture(portraits.scene)} plants className="pet--scene" />
        </ScrollArt>
        <div className="hero__text">
          <h1 className="hero-title">
            <span className="foil-text">{SITE_NAME}</span>
          </h1>
          <div className="reveal" style={{ "--i": 4 } as CSSProperties}>
            <p className="font-song mt-3 flex flex-wrap justify-center gap-x-6 pl-[0.18em] text-xl font-semibold tracking-[0.18em] text-paper sm:text-[1.65rem]">
              {SITE_SLOGAN.split(" · ").map((clause) => (
                <span key={clause}>{clause}</span>
              ))}
            </p>
            <p className="mx-auto mt-4 max-w-xl px-5 text-[0.9375rem] leading-7 text-pretty text-paper-dim sm:text-base sm:leading-8">
              <Clauses text={INTRO} />
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3 px-5 sm:gap-4">
              <LinkButton href={start.href} className="min-w-[9.75rem] px-4! sm:min-w-44">
                {start.label}
              </LinkButton>
              {only && sources.length > 0 && (
                <LinkButton href={`/${only.id}/lore`} variant="secondary" className="min-w-[9.75rem] bg-ink-2! px-4! sm:min-w-44">
                  翻看古籍
                </LinkButton>
              )}
            </div>
            {entries.length > 0 && <PetSwapNote species={entries[0].id} copy={entries[0].copy.pet} className="mx-auto mt-2 max-w-sm justify-center px-5" />}
          </div>
        </div>
      </section>
      <div aria-hidden="true" className="fret" />

      <section className="home-section" aria-labelledby="how-title">
        <div className="scroll-reveal flex items-center gap-4">
          <Seal char="法" />
          <h2 id="how-title" className="section-title">
            三步成盘
          </h2>
        </div>
        <ol className="mt-10 grid gap-6 md:grid-cols-3">
          {SITE_STEPS.map((s, i) => (
            <li key={s.n} className="frame scroll-reveal p-[7px]">
              {pictures[i]}
              <div className="px-5 pt-6 pb-7">
                <h3 className="flex items-baseline gap-3 text-xl tracking-[0.08em] text-paper">
                  <span aria-hidden="true" className="text-cinnabar-text">
                    {s.n}
                  </span>
                  {s.title}
                </h3>
                <p className="mt-3 text-[0.9375rem] leading-7 text-paper-dim">
                  <Clauses text={s.body} />
                </p>
              </div>
            </li>
          ))}
        </ol>
        <QuizEntry species={entries.map((e) => e.id)} />
        <HepanEntry species={entries.map((e) => e.id)} />
      </section>

      {sources.length > 0 && quotes.length > 0 && (
        <>
          <div aria-hidden="true" className="fret" />
          <section className="on-deep damask" aria-labelledby="lore-title">
            <div className="home-section grid items-center gap-10 lg:grid-cols-[1fr_1.35fr] lg:gap-16">
              <div className="scroll-reveal min-w-0">
                <div className="flex items-center gap-4">
                  <Seal char="据" />
                  <h2 id="lore-title" className="section-title">
                    古籍为据
                  </h2>
                </div>
                <p className="mt-6 max-w-md text-base leading-8 text-paper-dim">
                  解读里引的每一句都是书上的原文，逐字照录，点开能看到书名与出处。书里没有明文的地方，会写明是推演。
                </p>
                {only && (
                  <Link
                    href={`/${only.id}/lore`}
                    className="font-song mt-6 inline-flex min-h-11 items-center gap-3 text-lg font-semibold tracking-[0.08em] text-gold underline decoration-(--color-line-strong) underline-offset-8 transition-colors hover:decoration-gold"
                  >
                    {sources.join(" ")}
                    <span className="sr-only">，查看古籍条文</span>
                  </Link>
                )}
              </div>
              <div className="on-paper frame frame-corners scroll-reveal min-w-0 px-5 py-6 sm:px-8 sm:py-8">
                <ul className="ruled ruled--wide h-[21rem] text-xl sm:h-[25rem] sm:text-[1.375rem]">
                  {quotes.map((q) => (
                    <li key={q.quote}>
                      {q.quote}
                      <span className="ruled__source">{q.book}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
          <div aria-hidden="true" className="fret" />
        </>
      )}

      {only ? (
        <section className="home-section pb-0! text-center" aria-labelledby="start-title">
          <h2 id="start-title" className="section-title">
            {SITE_CLOSING}
          </h2>
          <div className="mt-8">
            <LinkButton href={start.href} className="min-w-60">
              {start.label}
            </LinkButton>
          </div>
        </section>
      ) : (
        <nav id="species" aria-label="选择物种" className="home-section">
          <ul className="grid gap-6 md:grid-cols-2">
            {entries.map(({ id, copy }) => (
              <li key={id}>
                <Link href={`/${id}`} className="frame card-hover block p-8">
                  <span className="font-song block text-3xl font-semibold text-paper">{copy.home.enter}</span>
                  <span className="mt-3 block text-sm leading-7 text-paper-dim">{copy.home.desc}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </PageShell>
  );
}
