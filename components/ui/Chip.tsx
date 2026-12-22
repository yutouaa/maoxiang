import type { ReactNode } from "react";
import { cx } from "./cx";

export type ChipTone = "plain" | "gold" | "cinnabar";

/**
 * 外形分两档：
 * - pill：签条。静态时只有描边，是「陈列的值」；传 onClick 时是按钮，另有淡底色、悬停加深。
 * - tag：小方标。只读的状态提示（依据标签、来源徽标），圆角与卡片、印格一致，更小、没有底色，不会被当成能点的。
 * 不靠 className 覆盖尺寸：同一属性的两个工具类谁赢取决于样式表里的顺序，写在后面的不一定生效。
 */
export type ChipVariant = "pill" | "tag";

const TONES: Record<ChipTone, string> = {
  plain: "border-(--color-line-strong) text-paper-dim",
  gold: "border-gold text-gold",
  cinnabar: "border-cinnabar-text text-cinnabar-text",
};

/**
 * 按钮态的底色与悬停（hover 在 Tailwind 里只对有悬停能力的设备生效，触屏不会粘住）。
 * 底色浓度有上限：再浓，文字与底的对比度在墨底卡片上会掉到 4.5:1 以下（金 12% 约 6.0，朱砂 12% 约 5.0）。
 */
const ACTION_TONES: Record<ChipTone, string> = {
  plain: "bg-paper/5 hover:bg-paper/8 aria-expanded:bg-paper/10",
  gold: "bg-gold/8 hover:bg-gold/12 aria-expanded:bg-gold/14",
  cinnabar: "bg-cinnabar-text/8 hover:bg-cinnabar-text/12 aria-expanded:bg-cinnabar-text/14",
};

/** 内边距按「变体 × 是否可点」一次写定，不在同一个元素上叠两个 px-*（谁生效取决于样式表顺序） */
const SHAPES: Record<ChipVariant, { still: string; action: string }> = {
  pill: { still: "rounded-[3px] px-3 py-1 text-[0.9375rem] leading-6", action: "rounded-[3px] px-4 py-1 text-[0.9375rem] leading-6" },
  tag: { still: "rounded-sm px-2 py-0.5 text-xs leading-5", action: "rounded-sm px-2 py-0.5 text-xs leading-5" },
};

/** 芯片：一个小标签。传 onClick 时渲染成按钮（触控区不小于 44px），否则是静态文字 */
export default function Chip({
  children,
  tone = "plain",
  variant = "pill",
  onClick,
  pressed,
  className,
  ...aria
}: {
  children: ReactNode;
  tone?: ChipTone;
  variant?: ChipVariant;
  onClick?: () => void;
  /** 作为开关按钮时的按下状态 */
  pressed?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-haspopup"?: "dialog" | "listbox" | "menu";
  /** 展开收起类按钮：展开后的内容区由 aria-controls 指向 */
  "aria-expanded"?: boolean;
  "aria-controls"?: string;
  "aria-describedby"?: string;
}) {
  const common = cx("inline-flex items-center gap-1.5 border", TONES[tone], className);
  if (!onClick) {
    return (
      <span className={cx(common, SHAPES[variant].still)} {...aria}>
        {children}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={cx(
        common,
        SHAPES[variant].action,
        ACTION_TONES[tone],
        "min-h-11 cursor-pointer transition-colors aria-expanded:shadow-[inset_0_0_0_1px_currentColor]",
      )}
      {...aria}
    >
      {children}
    </button>
  );
}
