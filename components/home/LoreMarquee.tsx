export interface MarqueeQuote {
  book: string;
  quote: string;
}

/**
 * 古籍原文滚动条：把展示集里的原文逐字排成一行慢慢走，让人一眼看出「每句有出处」。
 *
 * - 滚动的内容是装饰（aria-hidden）：完整原文在古籍条文页里可读，首页的「古籍为据」一行带链接过去。
 * - 能停：鼠标悬停（仅有悬停能力的设备）、键盘聚焦时暂停；整条滚动条上盖着一个透明的复选框「暂停古籍滚动」，
 *   点一下（触屏）或聚焦后按空格就切换，纯 CSS，不需要客户端脚本（WCAG 2.2.2：自动滚动超过 5 秒要有暂停的办法）。
 * - 「减少动效」时静止（globals.css）。
 * - 两组相同的内容首尾相接，走完半条正好无缝回到起点。
 */
export default function LoreMarquee({ quotes }: { quotes: MarqueeQuote[] }) {
  if (quotes.length === 0) return null;
  const group = (suffix: string) => (
    <ul className="marquee__group" key={suffix}>
      {quotes.map((q, i) => (
        <li key={`${suffix}-${i}`} className="flex shrink-0 items-baseline gap-3 whitespace-nowrap">
          <span className="font-kai text-gold">《{q.book}》</span>
          <span className="text-paper">{q.quote}</span>
          <span className="text-cinnabar-text">◆</span>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="marquee">
      <input type="checkbox" className="marquee__pause" aria-label="暂停古籍滚动" />
      <div aria-hidden="true" className="marquee__viewport text-base tracking-[0.12em]">
        <div className="marquee__track">
          {group("a")}
          {group("b")}
        </div>
      </div>
    </div>
  );
}
