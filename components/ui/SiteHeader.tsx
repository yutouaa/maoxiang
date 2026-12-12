import Link from "next/link";
import { SITE_NAME } from "../site";
import Seal from "./Seal";

/** 页头（吸顶）：印章加站名，右侧小字标出当前物种；站名链接回品牌页。不另加 aria-label：可见文字就是名字（WCAG 2.5.3），印章是装饰 */
export default function SiteHeader({ species, speciesLabel }: { species?: string; speciesLabel?: string }) {
  return (
    <header className="site-header">
      <div className="mx-auto flex w-full max-w-2xl items-center justify-between px-5 py-3">
        <Link href="/" className="group flex min-h-11 items-center gap-3">
          <Seal char="相" size="sm" className="transition-transform duration-300 ease-ink group-hover:-rotate-6 group-hover:scale-105" />
          <span className="font-kai text-xl tracking-[0.3em] text-paper">{SITE_NAME}</span>
        </Link>
        {species && speciesLabel ? (
          <Link href={`/${species}`} className="flex min-h-11 items-center text-sm tracking-[0.2em] text-paper-dim transition-colors hover:text-paper">
            {speciesLabel}
          </Link>
        ) : null}
      </div>
    </header>
  );
}
