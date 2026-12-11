import Link from "next/link";
import { SITE_NAME } from "../site";
import Seal from "./Seal";

/** 页头：印章加站名，右侧小字标出当前物种；站名链接回品牌页 */
export default function SiteHeader({ species, speciesLabel }: { species?: string; speciesLabel?: string }) {
  return (
    <header className="mx-auto flex w-full max-w-2xl items-center justify-between px-5 pt-6 pb-4">
      <Link href="/" className="flex min-h-11 items-center gap-3" aria-label={`${SITE_NAME}，回到首页`}>
        <Seal char="相" size="sm" />
        <span className="font-kai text-xl tracking-[0.3em] text-paper">{SITE_NAME}</span>
      </Link>
      {species && speciesLabel ? (
        <Link href={`/${species}`} className="flex min-h-11 items-center text-sm tracking-[0.2em] text-paper-dim hover:text-paper">
          {speciesLabel}
        </Link>
      ) : null}
    </header>
  );
}
