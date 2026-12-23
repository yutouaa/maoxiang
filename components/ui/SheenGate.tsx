"use client";

import { useEffect, useRef } from "react";

/**
 * 主按钮「自己扫光」（data-sheen="idle"）的门控：按钮在视口里才让动画走，滚出视口就暂停。
 *
 * 为什么要门控：这是一个无限循环的 CSS 动画，按钮在视口外时浏览器仍每秒为它产 60 帧（合成线程与 GPU 进程每秒醒 60 次），
 * 输入页的起盘按钮在表单底部，多数时候就在屏外。纯 CSS 的 content-visibility 方案试过，不起作用。
 *
 * 做法：只有 sheen 的按钮才渲染这个组件（Button、LinkButton 里按需挂上），所以按钮本身仍是服务端兼容组件。
 * 它渲染一个看不见的 <span hidden>，借它找到外面那个按钮，用 IntersectionObserver 在按钮上写 data-in-view；
 * 样式（app/globals.css）在没有 data-in-view 时把动画暂停，进入视口后从暂停处接着走。
 * data-in-view 由脚本直接写在 DOM 上、不在 React 的属性里，不会引起水合不一致；脚本没起来时按钮不扫光（只是装饰）。
 * 没有 IntersectionObserver 的浏览器直接标成在视口内，与以前一样一直扫。
 */
export default function SheenGate() {
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const button = mark.current?.closest("[data-sheen]");
    if (!button) return;
    if (typeof IntersectionObserver === "undefined") {
      button.setAttribute("data-in-view", "");
      return () => button.removeAttribute("data-in-view");
    }
    const observer = new IntersectionObserver((entries) => {
      // 同一批里取最后一条：它是按钮最新的状态
      const latest = entries[entries.length - 1];
      if (latest) button.toggleAttribute("data-in-view", latest.isIntersecting);
    });
    observer.observe(button);
    return () => {
      observer.disconnect();
      button.removeAttribute("data-in-view");
    };
  }, []);
  return <span ref={mark} hidden />;
}
