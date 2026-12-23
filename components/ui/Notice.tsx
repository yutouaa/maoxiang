import type { ReactNode } from "react";
import { cx } from "./cx";

const TONES = {
  info: "border-(--color-line) text-paper",
  warn: "border-gold/45 text-paper",
  error: "border-cinnabar-text/45 text-paper",
} as const;

/**
 * 提示条：error 用 role=alert（读屏立即播报），其余 role=status。
 * 文字永远是 paper 色，色彩只体现在边线，保证对比度。
 */
export default function Notice({
  tone = "info",
  title,
  children,
  className,
}: {
  tone?: keyof typeof TONES;
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cx("rounded-(--radius-control) border bg-ink-3 px-4 py-3 text-[1rem] leading-7", TONES[tone], className)}
    >
      {title && <p className="font-song text-base tracking-[0.1em] text-gold">{title}</p>}
      <div className={cx(title && "mt-1")}>{children}</div>
    </div>
  );
}
