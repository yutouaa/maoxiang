import Link from "next/link";
import { SITE_DISCLAIMER_SHORT } from "../site";

/** 页脚：免责短句加信息页入口。信息页按物种取文案，故需要 species 才显示链接 */
export default function SiteFooter({ species }: { species?: string }) {
  return (
    <footer className="mx-auto w-full max-w-2xl border-t border-(--color-line) px-5 py-8 text-sm text-paper-dim">
      <p className="tracking-[0.1em]">{SITE_DISCLAIMER_SHORT}</p>
      {species && (
        <nav aria-label="站点信息" className="mt-2 flex flex-wrap gap-x-6">
          <Link href={`/${species}/lore`} className="flex min-h-11 items-center underline-offset-4 hover:text-paper hover:underline">
            古籍条文
          </Link>
          <Link href={`/${species}/about`} className="flex min-h-11 items-center underline-offset-4 hover:text-paper hover:underline">
            关于本站
          </Link>
          <Link href={`/${species}/legal`} className="flex min-h-11 items-center underline-offset-4 hover:text-paper hover:underline">
            免责声明与隐私说明
          </Link>
        </nav>
      )}
    </footer>
  );
}
