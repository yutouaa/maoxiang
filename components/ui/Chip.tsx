import type { ReactNode } from "react";
import { cx } from "./cx";

export type ChipTone = "plain" | "gold" | "cinnabar";

/** 两档大小：pill 陈列一个值，tag 是更小的状态提示（依据标签、来源徽标） */
export type ChipVariant = "pill" | "tag";

const TONES: Record<ChipTone, string> = {
  plain: "border-(--color-line) text-paper-dim",
  gold: "border-gold/45 text-gold",
  cinnabar: "border-cinnabar-text/45 text-cinnabar-text",
};

const SHAPES: Record<ChipVariant, string> = {
  pill: "px-3 py-1 text-[1rem] leading-6",
  tag: "px-2 py-0.5 text-xs leading-5",
};

/** 小标签：只读的文字，不能点。能点的选项用 Choice，能改的面相用 FeatureChips 里的行 */
export default function Chip({ children, tone = "plain", variant = "pill", className }: { children: ReactNode; tone?: ChipTone; variant?: ChipVariant; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1.5 rounded-(--radius-tag) border", TONES[tone], SHAPES[variant], className)}>{children}</span>;
}
