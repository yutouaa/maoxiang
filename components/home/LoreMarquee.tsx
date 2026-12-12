export interface MarqueeQuote {
  book: string;
  quote: string;
}

/**
 * 古籍原文滚动条：把展示集里的原文逐字排成一行慢慢走，让人一眼看出「每句有出处」。
 * 只是装饰（aria-hidden）：同样的原文在古籍条文页里完整可读；两组相同的内容首尾相接，走完半条正好无缝回到起点。
 */
export default function LoreMarquee({ quotes }: { quotes: MarqueeQuote[] }) {
  if (quotes.length === 0) return null;
  const group = (suffix: string) => (
    <ul className="marquee__group" key={suffix}>
      {quotes.map((q, i) => (
        <li key={`${suffix}-${i}`} className="flex shrink-0 items-baseline gap-3 whitespace-nowrap">
          <span className="font-kai text-gold">《{q.book}》</span>
          <span className="text-paper-dim">{q.quote}</span>
          <span className="text-cinnabar-text">◆</span>
        </li>
      ))}
    </ul>
  );
  return (
    <div aria-hidden="true" className="marquee text-sm tracking-[0.12em]">
      <div className="marquee__track">
        {group("a")}
        {group("b")}
      </div>
    </div>
  );
}
