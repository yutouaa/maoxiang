import type { HTMLAttributes, ReactNode, Ref } from "react";
import PetPortrait, { type PetPortraitProps } from "../art/PetPortrait";
import { cx } from "./cx";

/**
 * 内页题头：红绫通栏，金字标题，下沿一条织锦。左缘与正文栏对齐。一页一个，里面是这页唯一的 h1。
 * pet：坐在织锦边上的那一位（结果页、404）。字会给它让出地方。
 */
export default function PageHead({
  title,
  before,
  pet,
  titleProps,
  children,
}: {
  title: ReactNode;
  /** 标题上方的内容，如面包屑 */
  before?: ReactNode;
  pet?: Pick<PetPortraitProps, "portrait" | "species" | "name">;
  /** 需要在脚本里聚焦标题的页面（出错页）用 */
  titleProps?: HTMLAttributes<HTMLHeadingElement> & { ref?: Ref<HTMLHeadingElement> };
  children?: ReactNode;
}) {
  return (
    <header className="page-head bleed-pad on-deep">
      {before}
      <h1 {...titleProps} className={cx("page-title reveal break-words", titleProps?.className)}>
        {title}
      </h1>
      {children}
      {pet && <PetPortrait {...pet} className="page-head__pet" />}
    </header>
  );
}
