"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { SpeciesCopy } from "../copy/schema";
import { Button } from "../ui/Button";

type Copy = SpeciesCopy["result"]["features"];

/** 「补选一项」入口。data-focus：取消或关掉选择器后，焦点回到这里 */
export function FeatureAddTrigger({ copy, disabled, onOpen }: { copy: Copy; disabled: boolean; onOpen: () => void }) {
  return (
    <Button
      variant="secondary"
      onClick={onOpen}
      disabled={disabled}
      data-focus="add"
      className="text-base! tracking-[0.15em]!"
    >
      {copy.add}
    </Button>
  );
}

/**
 * 选要补哪一项：下拉选好以后再点按钮才打开表单。按钮用 addConfirm（补选这一项），不复用入口的 add（补选一项）：
 * 入口是开始补选，这里是确定补下拉里选中的那一项。
 * 不在 change 时直接打开：Windows 上键盘在收起的下拉上按方向键就会立刻触发 change，
 * 一按就被带走，没法逐项浏览（WCAG 3.2.2：改动控件不应自动引起上下文变化）。
 */
export function FeatureAddPicker({
  options,
  copy,
  onPick,
  onCancel,
}: {
  options: Array<{ id: string }>;
  copy: Copy;
  onPick: (feature: string) => void;
  onCancel: () => void;
}) {
  const selectId = useId();
  const selectRef = useRef<HTMLSelectElement>(null);
  const [picked, setPicked] = useState("");

  // 入口按钮在选择器出现时卸载，焦点要自己接住
  useEffect(() => selectRef.current?.focus(), []);

  function onKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    // 下拉列表展开时的 Esc 由浏览器关列表，不会冒泡到这里
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
  }

  return (
    <form
      className="rounded-sm border border-(--color-line) p-3"
      onKeyDown={onKeyDown}
      onSubmit={(e) => {
        e.preventDefault();
        if (picked) onPick(picked);
      }}
    >
      <label className="field-label" htmlFor={selectId}>
        {copy.addPick}
      </label>
      <select
        id={selectId}
        ref={selectRef}
        className="field-input"
        value={picked}
        onChange={(e) => setPicked(e.target.value)}
      >
        <option value="" disabled>
          —
        </option>
        {options.map((f) => (
          <option key={f.id} value={f.id}>
            {f.id}
          </option>
        ))}
      </select>
      <div className="mt-3 flex flex-wrap gap-3">
        <Button type="submit" disabled={!picked} className="px-6!">
          {copy.addConfirm}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          {copy.cancel}
        </Button>
      </div>
    </form>
  );
}
