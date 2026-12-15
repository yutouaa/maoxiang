import { ViewTransition } from "react";

/**
 * 物种内的页面切换（输入页、结果页、古籍、关于、免责之间）。
 * app/template.tsx 只在最外层那一段变化时才重新挂载（首页与物种页之间），物种页之间走链接不会触发它；
 * 这一层补上：模板在物种布局之下，所以页头与页脚（在布局里，不重新挂载）原地不动，只有 main 里的内容淡出、浮入。
 * 不加任何共享元素：这些页面之间没有「同一个东西变了位置」的关系，进出场就够了。
 */
export default function SpeciesTemplate({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter="page-in" exit="page-out" default="none">
      {children}
    </ViewTransition>
  );
}
