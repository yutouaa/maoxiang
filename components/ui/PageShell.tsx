import type { ReactNode } from "react";
import { cx } from "./cx";
import SiteFooter from "./SiteFooter";
import SiteHeader from "./SiteHeader";

/** 页面骨架：跳转链接、页头、正文（手机满宽，桌面最宽 42rem）、页脚。body 是纵向 flex，正文 flex-1：内容短的页面（404、错误页）页脚也贴在视口底部 */
export default function PageShell({
  children,
  species,
  speciesLabel,
  className,
}: {
  children: ReactNode;
  /** 当前物种 id；有值时页头页脚的链接指向该物种的页面 */
  species?: string;
  /** 页头小字，如物种名 */
  speciesLabel?: string;
  className?: string;
}) {
  return (
    <>
      <a href="#main" className="skip-link">
        跳到正文
      </a>
      <SiteHeader species={species} speciesLabel={speciesLabel} />
      <main id="main" tabIndex={-1} className={cx("mx-auto w-full max-w-2xl flex-1 px-5 pb-16 outline-none", className)}>
        {children}
      </main>
      <SiteFooter species={species} />
    </>
  );
}
