import { ViewTransition } from "react";

/**
 * 页面切换的过渡：旧页淡出、新页浮入。
 * 这个模板在最外层，只有最外层那一段变化时才重新挂载：首页与物种页之间。物种页之间的切换见 app/[species]/template.tsx。
 * 只有 Link 与 router.push 这类「过渡」会触发；浏览器前进后退、不支持 View Transitions 的浏览器都直接切换。
 * 动画本身在 globals.css 里（.page-in / .page-out）；「减少动效」时伪元素的动画被单独关掉（那一段不吃全局的 * 选择器）。
 * 页头在 SiteHeader 里用带名字的 ViewTransition 单独成组，不跟着整页淡出。
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter="page-in" exit="page-out" default="none">
      {children}
    </ViewTransition>
  );
}
