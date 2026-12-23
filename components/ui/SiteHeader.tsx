import Link from "next/link";
import { ViewTransition } from "react";
import CreditBalance from "../credits/CreditBalance";
import { SITE_NAME } from "../site";
import { cx } from "./cx";
import Seal from "./Seal";

const NAV_LINK =
  "font-song min-h-11 min-w-11 items-center justify-center px-1.5 text-[0.9375rem] whitespace-nowrap font-semibold tracking-[0.08em] text-paper-dim transition-colors hover:text-gold sm:px-2";

const NAV_LINKS = [
  { path: "", label: "起盘", wideOnly: false },
  { path: "/lore", label: "古籍", wideOnly: false },
  { path: "/about", label: "关于", wideOnly: true },
] as const;

/**
 * 页头（吸顶）：印章加站名，右侧是当前物种的几个入口；站名链接回品牌页。
 * 不另加 aria-label：可见文字就是名字（WCAG 2.5.3），印章是装饰。
 * 链接都放在 nav 里，读屏的地标列表里能直接跳到；点击区高宽都不小于 44px。窄屏放不下时先收起「关于」，它在页脚还有一份；最窄的屏（不到 352px）再收起物种名，留出余额的位置。
 * 「账号」不分物种，每一页都有；登录了、开着点数时，它右边安静地放着余额（CreditBalance）。
 *
 * ViewTransition 只为给页头起名：页面切换时（app/template.tsx 把整页包进了过渡里）页头要留在原地，
 * 不能跟着正文一起淡出再淡入。起名靠它而不是 CSS 里的 view-transition-name：React 在过渡期间会给页面最外层的
 * 每个节点分配自己的名字，覆盖掉样式里写的；嵌套的、带名字的 ViewTransition 才不会被外层认领。
 * default="none"：它自己不产生进出场动画；share 必须是 auto（写 none 时 React 不起名，页头仍会被外层认领）。
 * 冻结页头的样式在 globals.css 的「页面切换」一段。
 */
export default function SiteHeader({ species, speciesLabel }: { species?: string; speciesLabel?: string }) {
  return (
    <ViewTransition name="site-header" share="auto" default="none">
      <header className="site-header">
        <div className="mx-auto flex w-full max-w-6xl items-center px-5 py-2.5 sm:px-8">
          <nav aria-label="主导航" className="flex flex-1 items-center justify-between">
            <Link href="/" className="group flex min-h-11 shrink-0 items-center gap-3 whitespace-nowrap">
              <Seal char="相" size="sm" className="transition-transform duration-300 ease-ink group-hover:-rotate-6 group-hover:scale-105" />
              <span className="font-song text-xl font-semibold tracking-[0.2em] text-paper">{SITE_NAME}</span>
              {speciesLabel ? <span className="font-song rule-l pl-3 text-sm text-paper-dim max-xs:hidden">{speciesLabel}</span> : null}
            </Link>
            <div className="-mr-2 flex items-center sm:gap-4">
              {species
                ? NAV_LINKS.map(({ path, label, wideOnly }) => (
                    <Link key={path} href={`/${species}${path}`} className={cx(NAV_LINK, wideOnly ? "hidden sm:flex" : "flex")}>
                      {label}
                    </Link>
                  ))
                : null}
              <Link href="/account" className={cx(NAV_LINK, "flex")}>
                账号
              </Link>
              <CreditBalance />
            </div>
          </nav>
        </div>
      </header>
    </ViewTransition>
  );
}
