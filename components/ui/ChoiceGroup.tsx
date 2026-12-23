import { useId } from "react";
import { cx } from "./cx";

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
}

/**
 * 单选组，信笺上的一行：左边是组名，右边是几个选项，选中的用朱笔圈起来。
 * 用原生 radio：Tab 进组、方向键切换、读屏报「第几个，共几个」都是浏览器现成的。
 * fieldset 补 role="radiogroup"（HTML 允许），legend 就是组名；不手写 aria-checked，原生 checked 已经是唯一来源。
 */
export default function ChoiceGroup<T extends string>({
  name,
  legend,
  options,
  value,
  onChange,
  long,
  note,
}: {
  name: string;
  legend: string;
  options: ChoiceOption<T>[];
  value: T;
  onChange: (v: T) => void;
  /** 选项字多：很窄的手机上放到组名下面，占满整行 */
  long?: boolean;
  /** 选项下面的一句说明，读屏念组名时一并念到 */
  note?: string;
}) {
  const noteId = useId();
  return (
    <fieldset role="radiogroup" aria-describedby={note ? noteId : undefined} className={cx("slip-row", long && "slip-row--long")}>
      <legend className="field-label">{legend}</legend>
      <div className="choices">
        {options.map((o) => (
          <label key={o.value} className="relative block">
            <input type="radio" name={name} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} className="peer sr-only" />
            <span
              data-active={o.value === value}
              className="choice peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-gold"
            >
              {o.label}
            </span>
          </label>
        ))}
      </div>
      {note && (
        <p id={noteId} className="slip-note">
          {note}
        </p>
      )}
    </fieldset>
  );
}
