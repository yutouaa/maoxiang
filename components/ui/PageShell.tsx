import type { ReactNode } from "react";
import { cx } from "./cx";
import SiteFooter from "./SiteFooter";
import SiteHeader from "./SiteHeader";

/** 页面骨架：跳转链接、页头、正文（手机、平板满宽，左右与页头对齐；桌面最宽 46rem；bleed 时不限宽，由页面自己分块）、页脚。body 是纵向 flex，正文 flex-1：内容短的页面（404、错误页）页脚也贴在视口底部 */
export default function PageShell({
  children,
  species,
  speciesLabel,
  bleed = false,
  className,
}: {
  children: ReactNode;
  /** 当前物种 id；有值时页头页脚的链接指向该物种的页面 */
  species?: string;
  /** 页头小字，如物种名 */
  speciesLabel?: string;
  /** 正文通栏：不限宽、不留边距，给一块一块铺满屏幕的页面用（首页） */
  bleed?: boolean;
  className?: string;
}) {
  return (
    <>
      <a href="#main" className="skip-link">
        跳到正文
      </a>
      <SiteHeader species={species} speciesLabel={speciesLabel} />
      <main id="main" tabIndex={-1} className={cx("w-full flex-1 outline-none", !bleed && "mx-auto px-5 pb-20 sm:px-8 lg:max-w-[46rem]", className)}>
        {children}
      </main>
      <SiteFooter species={species} />
    </>
  );
}
