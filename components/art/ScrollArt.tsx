import type { ReactNode } from "react";

/**
 * 画卷：一段工笔花卉草虫（公版藏品，出处见 docs/art.md），贴着底边铺满整块，上沿淡进页面底色。
 * children 和画放在同一个等比的盒子里（见 globals.css 的 .scroll-art），窗口怎么裁，坐在画里的那一位都在原来的石头旁边。
 * 窄屏用小一号的图。纯装饰，aria-hidden。
 */
export default function ScrollArt({ children, priority = false }: { children?: ReactNode; priority?: boolean }) {
  return (
    <div aria-hidden="true" className="scroll-art">
      <div className="scroll-art__stage">
        <picture>
          <source media="(min-width: 48rem)" srcSet="/art/scroll-wide.webp" width={2720} height={1395} />
          <img src="/art/scroll-small.webp" alt="" width={1520} height={780} decoding="async" fetchPriority={priority ? "high" : undefined} />
        </picture>
        {children}
      </div>
    </div>
  );
}
