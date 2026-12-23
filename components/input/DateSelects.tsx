"use client";

import { memo, useState } from "react";
import { dayCount, type DateFields } from "./validate";

export interface DateSelectLabels {
  year: string;
  month: string;
  day: string;
  pickYear: string;
  pickMonth: string;
  pickDay: string;
}

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

/** 单个下拉。可见文字是「选年」「2024 年」，可访问名称带上分组名（「出生日期：年」），读屏单独聚焦时也知道填的是哪一项 */
function DateSelect({
  name,
  accessibleName,
  value,
  placeholder,
  unit,
  options,
  onChange,
  invalid,
  describedBy,
}: {
  name: string;
  accessibleName: string;
  value: string;
  placeholder: string;
  unit: string;
  options: number[];
  onChange: (value: string) => void;
  invalid: boolean;
  describedBy?: string;
}) {
  return (
    <select
      name={name}
      aria-label={accessibleName}
      className="field-input"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      // 生日是猫的，不是用户的：别让浏览器拿个人资料里的生日来填
      autoComplete="off"
      required
      aria-invalid={invalid ? true : undefined}
      aria-describedby={describedBy}
    >
      <option value="">{placeholder}</option>
      {options.map((n) => (
        <option key={n} value={n}>
          {n} {unit}
        </option>
      ))}
    </select>
  );
}

/**
 * 年、月、（日）三个下拉。用原生 select：手机上是系统滚轮，微信内置浏览器里也稳，不依赖 type=date 的各家差异。
 * 「日」只列当月有的天数，2 月 30 日这类不存在的日期选不出来。
 * 月或年变化后，超出当月天数的「日」会被清空让用户重选，并用不可见的状态提示告诉读屏用户（看得见的用户直接看到下拉回到「选日」）。
 * parts="ym" 只出年月；"ymd" 出年月日。memo 包着：名字框每敲一个字，这几十个 option 不必跟着重画。
 */
export default memo(function DateSelects({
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
  const [dayCleared, setDayCleared] = useState(false);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  function set(patch: Partial<DateFields>) {
    const next = { ...value, ...patch };
    const dropDay = Boolean(next.day) && Number(next.day) > dayCount(next.year, next.month);
    if (dropDay) next.day = "";
    setDayCleared(dropDay && parts === "ymd");
    onChange(next);
  }

  const days = Array.from({ length: dayCount(value.year, value.month) }, (_, i) => i + 1);
  // 窄屏给年份多留一点；够宽时三等分，和上面的选项对齐（只有年月时空出第三格）
  const cols = parts === "ymd" ? "grid-cols-[1.25fr_1fr_1fr] sm:grid-cols-3" : "grid-cols-[1.25fr_1fr] sm:grid-cols-3";
  const common = { invalid: Boolean(error), describedBy };

  return (
    <fieldset id={id} className="slip-row slip-row--date" aria-describedby={describedBy}>
      <legend className="field-label">{legend}</legend>
      <div className={`field-group ${cols}`}>
        <DateSelect
          {...common}
          name={`${id}-year`}
          accessibleName={`${legend}：${labels.year}`}
          value={value.year}
          placeholder={labels.pickYear}
          unit={labels.year}
          options={years}
          onChange={(year) => set({ year })}
        />
        <DateSelect
          {...common}
          name={`${id}-month`}
          accessibleName={`${legend}：${labels.month}`}
          value={value.month}
          placeholder={labels.pickMonth}
          unit={labels.month}
          options={MONTHS}
          onChange={(month) => set({ month })}
        />
        {parts === "ymd" && (
          <DateSelect
            {...common}
            name={`${id}-day`}
            accessibleName={`${legend}：${labels.day}`}
            value={value.day}
            placeholder={labels.pickDay}
            unit={labels.day}
            options={days}
            onChange={(day) => set({ day })}
          />
        )}
      </div>
      {hint && (
        <p id={hintId} className="slip-note">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="slip-note slip-note--error">
          {error}
        </p>
      )}
      <p role="status" className="sr-only">
        {dayCleared ? `${legend}的${labels.day}超出了当月天数，已清空，请重新选择。` : ""}
      </p>
    </fieldset>
  );
});
