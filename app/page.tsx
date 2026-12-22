import type { CSSProperties } from "react";
import type { Metadata, ResolvingMetadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { listCopySpecies, loadCopy } from "@/components/copy/load";
import HomeBackdrop from "@/components/home/HomeBackdrop";
import LoreMarquee, { type MarqueeQuote } from "@/components/home/LoreMarquee";
import { loadDisplayLore } from "@/components/lore/load";
import { SITE_NAME, SITE_PICK, SITE_SLOGAN, SITE_STEPS } from "@/components/site";
import { LinkButton } from "@/components/ui/Button";
import PageShell from "@/components/ui/PageShell";
import { buildBrandShareMetadata } from "@/lib/card/brand-meta";
import { resolveOrigin } from "@/lib/card/origin";
import { loadQuiz } from "@/lib/quiz/load";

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
  const quizzes = entries.flatMap((e) => {
    const quiz = loadQuiz(e.id);
    return quiz ? [{ id: e.id, label: quiz.copy.homeEntry }] : [];
  });
  const only = entries.length === 1 ? entries[0] : null;

  const slogan = SITE_SLOGAN.split(" · ");

  return (
    <PageShell>
      <HomeBackdrop />

      <section className="pt-10 text-center">
        <h1 className="hero-title font-kai text-7xl leading-tight tracking-[0.12em] sm:text-8xl">
          <span className="foil-text">{SITE_NAME}</span>
        </h1>
        <div className="reveal" style={{ "--i": 4 } as CSSProperties}>
          <p className="font-kai mt-5 flex flex-wrap justify-center gap-x-7 pl-[0.3em] text-lg tracking-[0.3em] text-gold">
            {slogan.map((clause) => (
              <span key={clause}>{clause}</span>
            ))}
          </p>
          <p className="hero-lede mx-auto mt-6 max-w-md leading-8 text-paper-dim">
            <Clauses text={INTRO} />
          </p>
          <div className="mt-8 flex justify-center">
            <LinkButton href={only ? `/${only.id}` : "#species"} className="min-w-56">
              {only ? only.copy.home.enter : SITE_PICK}
            </LinkButton>
          </div>
          {quizzes.map((q) => (
            <div key={q.id} className="mt-4 flex justify-center">
              <LinkButton href={`/${q.id}/quiz`} variant="secondary" className="min-w-56 text-base! tracking-[0.1em]!">
                {q.label}
              </LinkButton>
            </div>
          ))}
        </div>
      </section>

      <div className="reveal mt-12" style={{ "--i": 7 } as CSSProperties}>
        <LoreMarquee quotes={quotes} />
        {sources.length > 0 &&
          (only ? (
            <Link
              href={`/${only.id}/lore`}
              className="mx-auto mt-2 flex min-h-11 w-fit items-center gap-4 text-sm tracking-[0.15em] underline decoration-(--color-line-strong) underline-offset-[6px] transition-colors hover:decoration-gold"
            >
              <span className="text-gold">古籍为据</span>
              <span className="text-paper-dim">{sources.join("　")}</span>
              <span className="sr-only">，查看古籍条文</span>
            </Link>
          ) : (
            <p className="mt-4 flex justify-center gap-4 text-sm tracking-[0.15em]">
              <span className="text-gold">古籍为据</span>
              <span className="text-paper-dim">{sources.join("　")}</span>
            </p>
          ))}
      </div>

      <section className="mt-16" aria-labelledby="how-title">
        <h2 id="how-title" className="font-kai text-center text-xl tracking-[0.3em] text-paper">
          三步成盘
        </h2>
        <ol className="mt-6 border-b border-(--color-line)">
          {SITE_STEPS.map((s) => (
            <li
              key={s.n}
              className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t border-(--color-line) py-5 sm:grid-cols-[2rem_8.5rem_1fr] sm:items-baseline sm:gap-x-5"
            >
              <span aria-hidden="true" className="font-kai text-2xl text-cinnabar-text">
                {s.n}
              </span>
              <h3 className="font-kai text-lg tracking-[0.1em] text-paper">{s.title}</h3>
              <p className="col-start-2 text-sm leading-7 text-paper-dim sm:col-start-3">
                <Clauses text={s.body} />
              </p>
            </li>
          ))}
        </ol>
      </section>

      {!only && (
        <nav id="species" aria-label="选择物种" className="mt-14">
          <ul className="space-y-4">
            {entries.map(({ id, copy }) => (
              <li key={id}>
                <Link href={`/${id}`} className="group card-hover block rounded-sm border border-(--color-line) bg-ink-2/80 p-6">
                  <span className="font-kai block text-3xl text-paper transition-transform duration-300 ease-ink group-hover:translate-x-1">
                    {copy.home.enter}
                  </span>
                  <span className="mt-2 block text-sm leading-7 text-paper-dim">{copy.home.desc}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </PageShell>
  );
}
