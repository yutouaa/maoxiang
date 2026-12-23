import type { ReactNode } from "react";

/** 开关式的选项按钮，外观与单选组里的选项相同：写在纸上的字，按下时用朱笔圈起来。一组几个时，外层放 role="group" 与 .choices */
export default function Choice({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} className="choice">
      {children}
    </button>
  );
}
