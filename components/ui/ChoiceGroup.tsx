import { cx } from "./cx";

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
}

/**
 * 单选组：原生 radio（Tab 进组、方向键切换、读屏报「第几个，共几个」都是浏览器现成的），外观是并排的「印格」。
 * fieldset 补 role="radiogroup"（HTML 允许），legend 就是组名；不手写 aria-checked，原生 checked 已经是唯一来源。
 * 选中项用朱砂边与底色，不只靠颜色：选中项另有加粗的 ✓ 前缀。
 */
export default function ChoiceGroup<T extends string>({
  name,
  legend,
  options,
  value,
  onChange,
  columns,
  describedBy,
}: {
  name: string;
  legend: string;
  options: ChoiceOption<T>[];
  value: T;
  onChange: (v: T) => void;
  /** 每行几个；默认全部并排。"stack" 表示手机竖排、宽屏三列 */
  columns?: 1 | 2 | 3 | "stack";
  describedBy?: string;
}) {
  const grid =
    columns === 1
      ? "grid-cols-1"
      : columns === 2
        ? "grid-cols-2"
        : columns === "stack"
          ? "grid-cols-1 min-[30rem]:grid-cols-3"
          : "grid-cols-3";
  return (
    <fieldset role="radiogroup" aria-describedby={describedBy} className="min-w-0 border-0 p-0">
      <legend className="field-label">{legend}</legend>
      <div className={cx("grid gap-2", columns ? grid : "grid-flow-col auto-cols-fr")}>
        {options.map((o) => {
          const checked = o.value === value;
          return (
            <label key={o.value} className="relative block">
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={checked}
                onChange={() => onChange(o.value)}
                className="peer sr-only"
              />
              <span
                data-active={checked}
                className="choice flex w-full items-center justify-center text-center peer-focus-visible:outline-2 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-gold"
              >
                {checked && (
                  <span aria-hidden="true" className="mr-1 font-bold text-cinnabar-text">
                    ✓
                  </span>
                )}
                {o.label}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
