import Link from "next/link";
import type { ButtonHTMLAttributes, MouseEvent, ReactNode } from "react";
import { cx } from "./cx";
import InkLoader from "./InkLoader";
import SheenGate from "./SheenGate";

export type ButtonVariant = "primary" | "secondary" | "ghost";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "btn btn-primary",
  secondary: "btn btn-secondary",
  ghost: "btn btn-ghost",
};

/** loading 时顶替调用方的 onClick；放在模块级，没有 loading、没有 onClick 的按钮在服务端渲染时不带任何函数属性 */
function ignoreClick(e: MouseEvent<HTMLButtonElement>) {
  e.preventDefault();
}

type Common = { variant?: ButtonVariant; className?: string; children: ReactNode };

/**
 * 主按钮每隔几秒自己扫一次光泽，只给页面上唯一最该点的那个按钮用。
 * 带 sheen 的按钮里会多挂一个很小的客户端组件（SheenGate），按钮滚出视口时暂停这个无限动画；不带 sheen 的按钮仍是纯服务端组件。
 */
type Sheen = { sheen?: boolean };

/**
 * 按钮。loading 时显示墨滴并标 aria-busy，点击被忽略。
 * loading 用 aria-disabled 而不是 disabled：点击后按钮变成原生禁用会丢掉键盘焦点（焦点掉回页面顶部），
 * 读屏与键盘用户就找不着刚才的位置；aria-disabled 保留焦点，样式与 disabled 相同（见 .btn[aria-disabled]）。
 * 回车触发的表单提交也是一次点击，同样被拦下。需要真正禁用时仍传 disabled。
 */
export function Button({
  variant = "primary",
  loading = false,
  sheen,
  className,
  children,
  disabled,
  type = "button",
  onClick,
  ...rest
}: Common & Sheen & { loading?: boolean } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children">) {
  return (
    <button
      type={type}
      className={cx(VARIANTS[variant], className)}
      disabled={disabled}
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      data-sheen={sheen ? "idle" : undefined}
      onClick={loading ? ignoreClick : onClick}
      {...rest}
    >
      {sheen && <SheenGate />}
      {loading && <InkLoader size="sm" />}
      {children}
    </button>
  );
}

/** 外观与按钮一致的站内链接 */
export function LinkButton({ href, variant = "primary", className, children, sheen }: Common & Sheen & { href: string }) {
  return (
    <Link href={href} className={cx(VARIANTS[variant], className)} data-sheen={sheen ? "idle" : undefined}>
      {sheen && <SheenGate />}
      {children}
    </Link>
  );
}
