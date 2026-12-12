import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";
import InkLoader from "./InkLoader";

export type ButtonVariant = "primary" | "secondary" | "ghost";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "btn btn-primary",
  secondary: "btn btn-secondary",
  ghost: "btn btn-ghost",
};

type Common = { variant?: ButtonVariant; className?: string; children: ReactNode };

/** 主按钮每隔几秒自己扫一次光泽，只给页面上唯一最该点的那个按钮用 */
type Sheen = { sheen?: boolean };

/** 按钮；loading 时禁用并显示墨滴，读屏读出 aria-busy */
export function Button({
  variant = "primary",
  loading = false,
  sheen,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: Common & Sheen & { loading?: boolean } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children">) {
  return (
    <button
      type={type}
      className={cx(VARIANTS[variant], className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-sheen={sheen ? "idle" : undefined}
      {...rest}
    >
      {loading && <InkLoader size="sm" />}
      {children}
    </button>
  );
}

/** 外观与按钮一致的站内链接 */
export function LinkButton({ href, variant = "primary", className, children, sheen }: Common & Sheen & { href: string }) {
  return (
    <Link href={href} className={cx(VARIANTS[variant], className)} data-sheen={sheen ? "idle" : undefined}>
      {children}
    </Link>
  );
}
