import { ViewTransition } from "react";

/**
 * 页面切换的过渡：模板在每次导航时重新挂载，所以旧页面淡出、新页面浮入都会触发。
 * 只有 Link 与 router.push 这类「过渡」会触发；浏览器前进后退、不支持 View Transitions 的浏览器都直接切换。
 * 动画本身在 globals.css 里（.page-in / .page-out），「减少动效」时被统一收成瞬间完成。
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter="page-in" exit="page-out" default="none">
      {children}
    </ViewTransition>
  );
}
