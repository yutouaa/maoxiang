import type { ReactNode } from "react";

/**
 * 分享位：结果页解读完成后出现。T6 的 components/share/ShareCardPanel 由 ResultView 作为 children 放进来，
 * 这里只管位置与标题。
 * 没有 children 时整块不渲染，页面上不会出现空标题。
 */
export default function ShareSlot({ title, children }: { title: string; children?: ReactNode }) {
  if (!children) return null;
  return (
    <section id="share" aria-labelledby="share-title" className="mt-10">
      <h2 id="share-title" className="font-kai text-xl tracking-[0.15em] text-gold">
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}
