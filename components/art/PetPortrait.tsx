import type { CSSProperties } from "react";
import type { Portrait } from "@/lib/portraits";
import { cx } from "../ui/cx";

/**
 * 画面里的那一位。照片按底边对齐放进容器给的框里，再罩一层画上的绢纹（按照片的轮廓裁），和工笔底图的光色靠拢。
 * plants：脚前再长几丛画上的花草，挡住坐着的地方；只给坐在画里的用。
 * 位置与大小由 className 对应的容器样式决定，照片换成别的长宽比也站得住。
 */
export default function PetPortrait({
  portrait,
  plants = false,
  className,
}: {
  portrait: Pick<Portrait, "src" | "width" | "height"> | null | undefined;
  plants?: boolean;
  className?: string;
}) {
  if (!portrait) return null;
  return (
    <span aria-hidden="true" className={cx("pet", className)} data-plants={plants || undefined} style={{ "--pet": `url("${portrait.src}")` } as CSSProperties}>
      {/* eslint-disable-next-line @next/next/no-img-element -- 已按用途裁好的小图，不走图片优化 */}
      <img src={portrait.src} alt="" width={portrait.width} height={portrait.height} decoding="async" />
      <span className="pet__silk" />
    </span>
  );
}
