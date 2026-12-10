import { cx } from "./cx";

/** 加载态：墨滴。label 给读屏用；减少动效偏好下不动 */
export default function InkLoader({
  label,
  size = "md",
  className,
}: {
  label?: string;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <span role={label ? "status" : undefined} className={cx("inline-flex items-center gap-3", className)}>
      <span aria-hidden="true" className={cx("ink-drop", size === "sm" && "scale-75")} />
      {label && <span className="text-sm tracking-[0.2em] text-paper-dim">{label}</span>}
    </span>
  );
}
