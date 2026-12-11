import type { ReactNode } from "react";
import { cx } from "./cx";

export type ChipTone = "plain" | "gold" | "cinnabar";

const TONES: Record<ChipTone, string> = {
  plain: "border-(--color-line-strong) text-paper-dim",
  gold: "border-gold text-gold",
  cinnabar: "border-cinnabar-text text-cinnabar-text",
};

/** 芯片：一个小标签。传 onClick 时渲染成按钮（触控区不小于 44px），否则是静态文字 */
export default function Chip({
  children,
  tone = "plain",
  onClick,
  pressed,
  className,
  ...aria
}: {
  children: ReactNode;
  tone?: ChipTone;
  onClick?: () => void;
  /** 作为开关按钮时的按下状态 */
  pressed?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-haspopup"?: "dialog" | "listbox" | "menu";
  "aria-expanded"?: boolean;
}) {
  const base = cx(
    "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm leading-6",
    TONES[tone],
    className,
  );
  if (!onClick) {
    return (
      <span className={base} {...aria}>
        {children}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={cx(base, "min-h-11 cursor-pointer px-4 transition-colors hover:bg-gold/10")}
      {...aria}
    >
      {children}
    </button>
  );
}
