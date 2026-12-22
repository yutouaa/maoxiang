import type { CSSProperties, ReactNode } from "react";
import { cx } from "./cx";
import Seal from "./Seal";

const TONES = {
  paper: "frame",
  /** 深青底：一页里最要紧的那一块（盘面） */
  deep: "on-deep damask frame frame-corners",
} as const;

/** 卡片：双线金框。传 title 时用 aria-labelledby 关联标题；seal 是标题前的朱印，一个字 */
export default function Card({
  title,
  id,
  seal,
  tone = "paper",
  aside,
  children,
  className,
  style,
  as: Tag = "section",
}: {
  title?: string;
  id?: string;
  seal?: string;
  tone?: keyof typeof TONES;
  /** 标题右侧的小字（如来源徽标） */
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  as?: "section" | "div" | "article";
}) {
  const headingId = title && id ? `${id}-title` : undefined;
  return (
    <Tag id={id} aria-labelledby={headingId} style={style} className={cx(TONES[tone], "px-5 py-6 sm:p-8", className)}>
      {title && (
        <header className="mb-6 flex items-center gap-3">
          {seal && <Seal char={seal} size="sm" />}
          <h2 id={headingId} className="text-2xl tracking-[0.12em] text-paper outline-none">
            {title}
          </h2>
          <span aria-hidden="true" className="h-px flex-1 bg-gradient-to-r from-gilt/70 to-transparent" />
          {aside}
        </header>
      )}
      {children}
    </Tag>
  );
}
