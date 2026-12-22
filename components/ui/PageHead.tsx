import type { ReactNode } from "react";

/** 内页题头：深青山影通栏，金字标题，下沿回纹。左缘与正文栏对齐。一页一个，里面是这页唯一的 h1 */
export default function PageHead({ title, before, children }: { title: ReactNode; /** 标题上方的内容，如面包屑 */ before?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head bleed-pad on-deep">
      {before}
      <h1 className="page-title reveal break-words">{title}</h1>
      {children}
    </header>
  );
}
