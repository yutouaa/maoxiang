import { cx } from "./cx";

const SIZES = {
  sm: "h-8 w-8 text-base",
  md: "h-11 w-11 text-2xl",
  lg: "h-16 w-16 text-4xl",
} as const;

/** 朱砂印章：一个字，装饰用，读屏软件忽略 */
export default function Seal({
  char,
  size = "md",
  className,
}: {
  char: string;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <span aria-hidden="true" className={cx("seal inline-flex shrink-0 items-center justify-center", SIZES[size], className)}>
      {char}
    </span>
  );
}
