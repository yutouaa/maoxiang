"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { READING_COST } from "@/lib/credits/rules";
import { cx } from "../ui/cx";
import { refreshCredits } from "./refresh";
import { creditsUnknown, useCredits } from "./store";

/**
 * 页头最右边的点数余额：登录了、开着点数才有。页面别处都不提点数，要用多少、怎么退，点开这里看。
 * 点开是就地展开的一小块，不跳页：正在填的表单不会丢。
 */
export default function CreditBalance() {
  const balance = useCredits()?.balance ?? null;
  /** 第一次露面时的余额：之后变了，数字轻轻换一下 */
  const [first, setFirst] = useState(balance);
  if (first === null && balance !== null) setFirst(balance);
  /** 换页后的页头一挂上就有余额，不用再演一遍进场 */
  const [arriving] = useState(balance === null);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  // 不与首屏抢：等页面空下来再问；账号页、合盘页自己会问，那就不问了
  useEffect(() => {
    const ask = () => {
      if (creditsUnknown()) void refreshCredits();
    };
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(ask, { timeout: 2000 });
      return () => window.cancelIdleCallback(handle);
    }
    const timer = setTimeout(ask, 300); // 没有 requestIdleCallback（Safari）
    return () => clearTimeout(timer);
  }, []);

  // 点到外面就收起。Safari 里点按钮不给焦点，光靠 onBlur 收不起来
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  if (balance === null) return null;

  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        setOpen(false);
        button.current?.focus();
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          setOpen(!open);
          if (!open) void refreshCredits(); // 别的页面可能刚用过
        }}
        className={cx("credit-balance flex min-h-11 min-w-11 items-center justify-center overflow-hidden px-1.5 max-[24rem]:px-1 text-note whitespace-nowrap text-paper-dim tabular-nums transition-colors hover:text-gold sm:px-2", arriving && "credit-arrive")}
        data-testid="credit-balance-top"
      >
        <span className="sr-only">点数余额</span>
        <span key={balance} className={cx("inline-block", balance !== first && "credit-tick")}>
          {balance} 点
        </span>
      </button>
      {open && (
        <div id={panelId} className="absolute top-full right-0 w-max pt-1" data-testid="credit-panel">
          {/* 定位放在外层：.frame 自己定了 position */}
          <div className="credit-panel frame px-5 pt-4 pb-2 text-note">
            <p className="text-paper">每次解读用 {READING_COST} 点</p>
            <p className="text-paper-dim">没写成会自动退回</p>
            <Link href="/account#credits" onClick={() => setOpen(false)} className="flex min-h-11 w-fit items-center text-gold underline underline-offset-4">
              看明细
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
