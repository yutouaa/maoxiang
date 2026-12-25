"use client";

import type { CSSProperties } from "react";
import type { Picture } from "@/lib/portraits";
import { cx } from "../ui/cx";
import { useOwnPet } from "./own-pet";

export interface PetPortraitProps {
  /** 默认的那一位；物种没有登记照片时为空 */
  portrait: Picture | null | undefined;
  /** 给了才会换成自家的那只（本机存着的抠图，见 own-pet.ts） */
  species?: string;
  /** 这一处讲的是某一只：名字对得上才换 */
  name?: string;
  /** 圆窗：没抠成的方形照片也能放 */
  round?: boolean;
  /** 在首屏之外：不抢首屏的带宽（不预载，靠近了才取）。首屏里的别设 */
  lazy?: boolean;
  /** 脚前再长几丛画上的花草，挡住坐着的地方；只给坐在画里的用 */
  plants?: boolean;
  className?: string;
}

/**
 * 画面里的那一位，可以换成用户自家的。照片按底边对齐放进容器给的框里，再罩一层画上的绢纹（按照片的轮廓裁），和工笔底图的光色靠拢。
 * 位置与大小由 className 对应的容器样式决定，照片换成别的长宽比也站得住。
 */
export default function PetPortrait({ species, ...rest }: PetPortraitProps) {
  return species === undefined ? <Figure {...rest} /> : <OwnFigure species={species} {...rest} />;
}

function OwnFigure({ species, name, ...rest }: PetPortraitProps & { species: string }) {
  const own = useOwnPet(species, name);
  if (own && (own.kind === "cutout" || rest.round)) {
    return <Figure {...rest} portrait={{ src: own.url, width: own.width, height: own.height }} own={own.kind} />;
  }
  return <Figure {...rest} />;
}

function Figure({ portrait, plants, className, own, lazy }: Omit<PetPortraitProps, "species" | "name"> & { own?: "cutout" | "photo" }) {
  if (!portrait) return null;
  return (
    // key：换了一张就重新浮现，不是硬切
    <span
      key={portrait.src}
      aria-hidden="true"
      className={cx("pet", className)}
      data-plants={plants || undefined}
      data-edge={portrait.edge}
      data-own={own}
      style={{ "--pet": `url("${portrait.src}")` } as CSSProperties}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- 已按用途裁好的小图或 blob: 地址，不走图片优化 */}
      <img src={portrait.src} alt="" width={portrait.width} height={portrait.height} decoding="async" loading={lazy ? "lazy" : undefined} />
      <span className="pet__silk" />
    </span>
  );
}
