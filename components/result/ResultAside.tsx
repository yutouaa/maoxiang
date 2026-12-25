import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * 结果页宽屏的左栏：吸顶并封顶高度（样式见 globals.css 的 .result-aside）。
 * 栏里内容比封顶高度多时会出现栏内滚动，这时它必须能用键盘滚动（axe 的 scrollable-region-focusable，
 * Safari 不会自动给可滚动区域加焦点），所以只在真正可滚动时才加 tabindex 与 region 标记：
 * 窄屏单列、或视口高到装得下时，不多出一个没用的 Tab 停靠点。
 * 区域名用栏里两张卡的标题（Card 给标题的 id 是「<卡 id>-title」），不另起文案。
 */
export default function ResultAside({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    // 栏自己的盒子（视口变化）和里面各块的盒子（字体加载、换行变化）变了，都重新量一次。
    // 内容高度不能用 scrollHeight：入场动画里的 transform 会撑大它，动画一结束盒子没变、观察器不再触发，结论就停在错的上面。
    // offsetTop / offsetHeight 不受 transform 影响。
    const check = () => {
      const first = el.firstElementChild as HTMLElement | null;
      const last = el.lastElementChild as HTMLElement | null;
      const content = first && last ? last.offsetTop + last.offsetHeight - first.offsetTop : 0;
      setScrollable(content > el.clientHeight + 1);
    };
    const observer = new ResizeObserver(check);
    observer.observe(el);
    for (const child of Array.from(el.children)) observer.observe(child);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className="result-aside min-w-0 space-y-6 sm:space-y-8"
      {...(scrollable ? { tabIndex: 0, role: "region", "aria-labelledby": labelledBy } : {})}
    >
      {children}
    </div>
  );
}
