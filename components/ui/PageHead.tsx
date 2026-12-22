import type { HTMLAttributes, ReactNode, Ref } from "react";
import { cx } from "./cx";

/**
 * 内页题头：深青山影通栏，金字标题，下沿回纹。左缘与正文栏对齐。一页一个，里面是这页唯一的 h1。
 * figure：坐在回纹上的那一位（见 components/art/figure.ts），只给没什么内容的页面添一点活气（404）。
 */
export default function PageHead({
  title,
  before,
  figure,
  titleProps,
  children,
}: {
  title: ReactNode;
  /** 标题上方的内容，如面包屑 */
  before?: ReactNode;
  figure?: string | null;
  /** 需要在脚本里聚焦标题的页面（出错页）用 */
  titleProps?: HTMLAttributes<HTMLHeadingElement> & { ref?: Ref<HTMLHeadingElement> };
  children?: ReactNode;
}) {
  return (
    <header className="page-head bleed-pad on-deep">
      {before}
      <h1 {...titleProps} className={cx("page-title reveal break-words", titleProps?.className)}>
        {title}
      </h1>
      {children}
      {figure && (
        // eslint-disable-next-line @next/next/no-img-element -- 内联 SVG，装饰
        <img className="page-head__figure" src={figure} alt="" width={400} height={440} />
      )}
    </header>
  );
}
