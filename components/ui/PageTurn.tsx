"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, ViewTransition } from "react";
import { turnBetween, type Turn } from "./page-turn";

/** 当前页在历史记录里的位置。TypeScript 自带的 DOM 类型还没有 Navigation API；老浏览器里也没有，回 null */
function historyIndex(): number | null {
  return (window as { navigation?: { currentEntry: { index: number } | null } }).navigation?.currentEntry?.index ?? null;
}

/** React 是不是正用 View Transitions 换页。老浏览器不认这个选择器，matches 会抛错 */
function inViewTransition(): boolean {
  try {
    return document.documentElement.matches(":active-view-transition");
  } catch {
    return false;
  }
}

/**
 * 上一次翻页还在走，就让它立刻走完；返回有没有这么做。
 * 只认已经在动的：React 正在换页的那一刻，新的过渡还没有动画，不会被误伤。
 * 不用 skipTransition()：过渡还没准备好时跳过，React 会当成错误报出来。
 */
function finishRunningTurn(): boolean {
  const running = document.getAnimations().filter((a) => (a.effect as KeyframeEffect | null)?.pseudoElement?.startsWith("::view-transition"));
  for (const animation of running) animation.finish();
  return running.length > 0;
}

/**
 * 上下页切换：整站像一卷横着展开的画，去下一页往后展，回上一页往前收，两页之间隔着一道红绫。
 * 放在根布局里，路径一变就换一个 key；页面本身不用包任何东西，链接也不用逐个标方向。样式在 globals.css「上下页切换」。
 *
 * 两条路：
 * - 点链接、router.push：React 走 View Transitions，旧页与新页各是一张快照，按 html 上的 data-turn 往两边走，
 *   这个元素只负责触发过渡，并给红绫占一个名字（page-turn）。
 * - 浏览器的后退、前进（React 为了还原滚动位置，不给它过渡），以及不支持 View Transitions 的浏览器：
 *   这个元素自己当一张空白的绢，盖住新页再抽走，看到的方向一样。
 * iOS 左滑返回、安卓的预测式返回自带动画（hasUAVisualTransition），这时不再叠一层；
 * 老系统说不清自己动没动，触屏上就当它动过了。
 *
 * 过渡期间页面本身点不到（浏览器只画快照），所以手指或鼠标一按下就把这一次翻完，不让人等。
 */
export default function PageTurn() {
  const path = usePathname();
  const mark = useRef<HTMLDivElement>(null);
  const shown = useRef(path);
  const index = useRef<number | null>(null);
  /** 浏览器后退、前进时记下来，等那一页真正换上来再用；按路径与历史记录里的位置认，中间插进来的别的换页不会认错 */
  const traversal = useRef<{ path: string; index: number | null; turn: Turn; animated: boolean } | null>(null);

  useEffect(() => {
    index.current = historyIndex();
    // 捕获阶段：路由也听 popstate，并且会当场换页，方向得赶在它前面记好
    const onPopState = (e: PopStateEvent) => {
      const now = historyIndex();
      const forward = now !== null && index.current !== null && now > index.current;
      index.current = now;
      const to = window.location.pathname;
      // 没有 Navigation API 时只能按路径认：路径没变（页内锚点）就不记，免得以后点链接到同一页时认错
      traversal.current =
        now === null && to === shown.current
          ? null
          : { path: to, index: now, turn: forward ? "next" : "back", animated: e.hasUAVisualTransition ?? window.matchMedia("(pointer: coarse)").matches };
    };
    window.addEventListener("popstate", onPopState, true);
    window.addEventListener("pointerdown", finishRunningTurn, true);
    return () => {
      window.removeEventListener("popstate", onPopState, true);
      window.removeEventListener("pointerdown", finishRunningTurn, true);
    };
  }, []);

  useLayoutEffect(() => {
    if (shown.current === path) return;
    index.current = historyIndex();
    const popped = traversal.current?.path === path && traversal.current.index === index.current ? traversal.current : null;
    const turn = popped?.turn ?? turnBetween(shown.current, path);
    shown.current = path;
    if (popped) traversal.current = null;
    document.documentElement.dataset.turn = turn;
    // 翻到一半就按了后退：旧的那次先收掉，不然它的快照会盖在新页上接着走
    const cut = popped !== null && finishRunningTurn();
    if ((cut || !inViewTransition()) && !popped?.animated) mark.current?.setAttribute("data-turn", turn);
  }, [path]);

  return (
    <ViewTransition key={path} name="page-turn" share="page-turn" default="none">
      <div ref={mark} aria-hidden="true" className="page-turn" />
    </ViewTransition>
  );
}
