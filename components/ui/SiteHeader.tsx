import Link from "next/link";
import { ViewTransition } from "react";
import { SITE_NAME } from "../site";
import Seal from "./Seal";

/**
 * 页头（吸顶）：印章加站名，右侧小字标出当前物种；站名链接回品牌页。
 * 不另加 aria-label：可见文字就是名字（WCAG 2.5.3），印章是装饰。
 * 链接放在 nav 里，读屏的地标列表里能直接跳到；右侧的物种链接与「账号」点击区都至少 44px 宽（物种名常只有一个字），两者之间靠各自的点击区隔开。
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
        <div className="mx-auto flex w-full max-w-2xl items-center px-5 py-3">
          <nav aria-label="主导航" className="flex flex-1 items-center justify-between">
            <Link href="/" className="group flex min-h-11 items-center gap-3">
              <Seal char="相" size="sm" className="transition-transform duration-300 ease-ink group-hover:-rotate-6 group-hover:scale-105" />
              <span className="font-kai text-xl tracking-[0.3em] text-paper">{SITE_NAME}</span>
            </Link>
            <div className="flex items-center">
              {species && speciesLabel ? (
                <Link
                  href={`/${species}`}
                  className="flex min-h-11 min-w-11 items-center justify-end text-sm tracking-[0.2em] text-paper-dim transition-colors hover:text-paper"
                >
                  {speciesLabel}
                </Link>
              ) : null}
              <Link
                href="/account"
                className="flex min-h-11 min-w-11 items-center justify-end text-sm tracking-[0.2em] text-paper-dim transition-colors hover:text-paper"
              >
                账号
              </Link>
            </div>
          </nav>
        </div>
      </header>
    </ViewTransition>
  );
}
