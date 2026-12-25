import Link from "next/link";
import CreditBalance from "../credits/CreditBalance";
import { SITE_NAME } from "../site";
import { cx } from "./cx";
import Seal from "./Seal";

const NAV_LINK =
  "font-song min-h-11 min-w-11 items-center justify-center px-1.5 max-[24rem]:px-1 text-label whitespace-nowrap font-semibold text-paper-dim transition-colors hover:text-gold sm:px-2";

const NAV_LINKS = [
  { path: "", label: "起盘", wideOnly: false },
  { path: "/lore", label: "古籍", wideOnly: false },
  { path: "/about", label: "关于", wideOnly: true },
] as const;

/**
 * 页头（吸顶）：印章加站名，右侧是当前物种的几个入口；站名链接回品牌页。
 * 不另加 aria-label：可见文字就是名字（WCAG 2.5.3），印章是装饰。
 * 链接都放在 nav 里，读屏的地标列表里能直接跳到；点击区高宽都不小于 44px。窄屏放不下时先收起「关于」，它在页脚还有一份；更窄的屏（不到 384px）再收起物种名、收紧间距，320px 宽也放得下四位数的余额。
 * 「账号」不分物种，每一页都有；登录了、开着点数时，它右边安静地放着余额（CreditBalance）。
 *
 * 上下页切换时页头留在原地，不跟着页面走：靠 .site-header 上的 view-transition-name 单独成组，
 * 首页与物种页各有一份页头，同名就当成同一个。见 globals.css「上下页切换」与 PageTurn。
 */
export default function SiteHeader({ species, speciesLabel }: { species?: string; speciesLabel?: string }) {
  return (
    <header className="site-header">
      <div className="mx-auto flex w-full max-w-6xl items-center px-5 py-2.5 sm:px-8">
        <nav aria-label="主导航" className="flex flex-1 items-center justify-between">
          <Link href="/" className="group flex min-h-11 shrink-0 items-center gap-3 whitespace-nowrap max-[24rem]:gap-2">
            <Seal char="相" size="sm" className="transition-transform duration-300 ease-ink group-hover:-rotate-6 group-hover:scale-105" />
            <span className="wordmark text-paper">{SITE_NAME}</span>
            {speciesLabel ? <span className="rule-l pl-3 text-note text-paper-dim max-[24rem]:hidden">{speciesLabel}</span> : null}
          </Link>
          <div className="-mr-2 flex items-center max-[24rem]:-mr-1 sm:gap-4">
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
  );
}
