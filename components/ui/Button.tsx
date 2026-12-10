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

/** 按钮；loading 时禁用并显示墨滴，读屏读出 aria-busy */
export function Button({
  variant = "primary",
  loading = false,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: Common & { loading?: boolean } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children">) {
  return (
    <button
      type={type}
      className={cx(VARIANTS[variant], className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <InkLoader size="sm" />}
      {children}
    </button>
  );
}

/** 外观与按钮一致的站内链接 */
export function LinkButton({ href, variant = "primary", className, children }: Common & { href: string }) {
  return (
    <Link href={href} className={cx(VARIANTS[variant], className)}>
      {children}
    </Link>
  );
}
