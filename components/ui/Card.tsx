import type { CSSProperties, ReactNode } from "react";
import { cx } from "./cx";

/** 卡片：墨色底、金线边。传 title 时用 aria-labelledby 关联标题 */
export default function Card({
  title,
  id,
  aside,
  children,
  className,
  style,
  as: Tag = "section",
}: {
  title?: string;
  id?: string;
  /** 标题右侧的小字（如来源徽标） */
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  as?: "section" | "div" | "article";
}) {
  const headingId = title && id ? `${id}-title` : undefined;
  return (
    <Tag id={id} aria-labelledby={headingId} style={style} className={cx("rounded-sm border border-(--color-line) bg-ink-2 p-5", className)}>
      {title && (
        <header className="mb-4 flex items-baseline justify-between gap-3">
          <h2 id={headingId} className="font-kai text-xl tracking-[0.15em] text-gold">
            {title}
          </h2>
          {aside}
        </header>
      )}
      {children}
    </Tag>
  );
}
