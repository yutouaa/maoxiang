"use client";

import { dayCount, type DateFields } from "./validate";

export interface DateSelectLabels {
  year: string;
  month: string;
  day: string;
  pickYear: string;
  pickMonth: string;
  pickDay: string;
}

/**
 * 年、月、（日）三个下拉。用原生 select：手机上是系统滚轮，微信内置浏览器里也稳，不依赖 type=date 的各家差异。
 * parts="ym" 只出年月；"ymd" 出年月日。月或年变化后，超出当月天数的「日」会被清空，让用户重选。
 */
export default function DateSelects({
  id,
  legend,
  value,
  onChange,
  years,
  parts,
  labels,
  error,
  hint,
}: {
  id: string;
  legend: string;
  value: DateFields;
  onChange: (v: DateFields) => void;
  years: number[];
  parts: "ym" | "ymd";
  labels: DateSelectLabels;
  error?: string;
  hint?: string;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  function set(patch: Partial<DateFields>) {
    const next = { ...value, ...patch };
    if (next.day && Number(next.day) > dayCount(next.year, next.month)) next.day = "";
    onChange(next);
  }

  const days = Array.from({ length: dayCount(value.year, value.month) }, (_, i) => i + 1);
  const cols = parts === "ymd" ? "grid-cols-[1.3fr_1fr_1fr]" : "grid-cols-[1.3fr_1fr]";

  return (
    <fieldset id={id} className="min-w-0 border-0 p-0" aria-describedby={describedBy}>
      <legend className="field-label">{legend}</legend>
      <div className={`grid gap-3 ${cols}`}>
        <select
          aria-label={`${legend}：${labels.year}`}
          className="field-input"
          value={value.year}
          onChange={(e) => set({ year: e.target.value })}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        >
          <option value="">{labels.pickYear}</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y} {labels.year}
            </option>
          ))}
        </select>
        <select
          aria-label={`${legend}：${labels.month}`}
          className="field-input"
          value={value.month}
          onChange={(e) => set({ month: e.target.value })}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        >
          <option value="">{labels.pickMonth}</option>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
            <option key={m} value={m}>
              {m} {labels.month}
            </option>
          ))}
        </select>
        {parts === "ymd" && (
          <select
            aria-label={`${legend}：${labels.day}`}
            className="field-input"
            value={value.day}
            onChange={(e) => set({ day: e.target.value })}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
          >
            <option value="">{labels.pickDay}</option>
            {days.map((d) => (
              <option key={d} value={d}>
                {d} {labels.day}
              </option>
            ))}
          </select>
        )}
      </div>
      {hint && (
        <p id={hintId} className="mt-2 text-sm leading-6 text-paper-dim">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="mt-2 text-sm leading-6 text-cinnabar-text">
          {error}
        </p>
      )}
    </fieldset>
  );
}
