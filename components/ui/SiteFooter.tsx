import Link from "next/link";
import { SITE_DISCLAIMER_SHORT, SITE_NAME, SITE_SLOGAN } from "../site";
import Seal from "./Seal";

/** 信息页入口：路径段与链接文字。三个入口共用同一套样式，触控区高 44px */
const INFO_LINKS = [
  { path: "lore", label: "古籍条文" },
  { path: "about", label: "关于本站" },
  { path: "legal", label: "免责声明与隐私说明" },
] as const;

/** 页脚：一截画卷，下面是站名、免责短句与信息页入口。信息页按物种取文案，故需要 species 才显示链接 */
export default function SiteFooter({ species }: { species?: string }) {
  return (
    <footer className="text-sm">
      <div aria-hidden="true" className="footer-art" />
      <div className="on-deep damask">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 pt-8 pb-10 sm:px-8 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="flex items-center gap-3">
              <Seal char="相" size="sm" />
              <span className="font-song text-xl font-semibold tracking-[0.2em] text-gold">{SITE_NAME}</span>
              <span className="font-song tracking-[0.12em] text-paper-dim">{SITE_SLOGAN}</span>
            </p>
            <p className="mt-4 tracking-[0.06em] text-paper-dim">{SITE_DISCLAIMER_SHORT}</p>
          </div>
          {species && (
            <nav aria-label="站点信息" className="flex flex-wrap gap-x-7">
              {INFO_LINKS.map(({ path, label }) => (
                <Link key={path} href={`/${species}/${path}`} className="flex min-h-11 items-center text-paper underline-offset-4 transition-colors hover:text-gold hover:underline">
                  {label}
                </Link>
              ))}
            </nav>
          )}
        </div>
      </div>
    </footer>
  );
}
