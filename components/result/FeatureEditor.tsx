"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import { Button } from "../ui/Button";
import Notice from "../ui/Notice";
import Swatch from "./Swatch";
import type { FeatureAtom, FeatureVocab } from "./vocab";

type Copy = SpeciesCopy["result"]["features"];

/** 一行选项：整行是同一个点击区（标签包着控件），已选的行有底色，原生控件本身也显示选中，不只靠颜色 */
function OptionRow({
  type,
  name,
  checked,
  onChange,
  children,
}: {
  type: "radio" | "checkbox";
  name: string;
  checked: boolean;
  onChange: () => void;
  children: ReactNode;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-(--radius-tag) px-2 py-1.5 hover:bg-cinnabar/4 has-checked:bg-cinnabar/7">
      {/* shrink-0：选项文字很长时，控件不会被挤扁 */}
      <input
        type={type}
        name={name}
        checked={checked}
        onChange={onChange}
        className="mt-1 h-5 w-5 shrink-0 accent-(--color-cinnabar)"
      />
      <span className="leading-7">{children}</span>
    </label>
  );
}

/**
 * 改一项特征的表单：原生单选（many 时是复选）放在 fieldset 里，方向键、空格、回车都是浏览器现成的。
 * 焦点：打开时落到标题（legend）；Esc 等同「取消」；保存失败时落到错误提示，读屏会读出原因。
 * 保存成功或取消后，焦点回到哪里由外层决定（表单已经卸载，管不到）。
 */
export default function FeatureEditor({
  id,
  feature,
  residual,
  current,
  copy,
  busy,
  error,
  onSave,
  onCancel,
}: {
  /** 给触发它的芯片的 aria-controls 用 */
  id: string;
  feature: FeatureVocab["features"][number];
  residual: string;
  current: string[];
  copy: Copy;
  busy: boolean;
  error: string | null;
  onSave: (values: string[]) => void;
  onCancel: () => void;
}) {
  const [picked, setPicked] = useState<string[]>(current);
  const headingRef = useRef<HTMLLegendElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const name = `edit-${feature.id}`;
  const type = feature.many ? "checkbox" : "radio";
  // 原先没有值的那一项就是在补选（从「补选一项」进来的），标题跟着叫「补选」；改已有的芯片叫「修改」
  const adding = current.length === 0;

  useEffect(() => headingRef.current?.focus(), []);
  // 保存按钮在保存中被禁用，焦点会丢；失败后把焦点交给错误提示，读屏读出原因
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  const options: FeatureAtom[] = [...feature.atoms, { id: residual }];
  const toggle = (value: string) =>
    setPicked((p) => (feature.many ? (p.includes(value) ? p.filter((x) => x !== value) : [...p, value]) : [value]));

  function onKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    if (e.key === "Escape" && !busy) {
      e.preventDefault();
      onCancel();
    }
  }

  return (
    <form
      id={id}
      className="mt-4 rounded-(--radius-control) bg-ink-3 p-4"
      onKeyDown={onKeyDown}
      onSubmit={(e) => {
        e.preventDefault();
        onSave(picked);
      }}
    >
      <fieldset className="min-w-0 border-0 p-0" disabled={busy}>
        <legend ref={headingRef} tabIndex={-1} className="font-song text-lg tracking-[0.1em] text-gold outline-none">
          {fill(adding ? copy.addTitle : copy.editTitle, { feature: feature.id })}
        </legend>
        <p className="mt-1 text-sm text-paper-dim">{copy.pickOne}</p>
        <div className="-mx-2 mt-3 flex flex-col gap-2">
          {options.map((o) => (
            <OptionRow key={o.id} type={type} name={name} checked={picked.includes(o.id)} onChange={() => toggle(o.id)}>
              {o.swatch && (
                <span className="mr-2 inline-flex align-[-0.15em]">
                  <Swatch colors={o.swatch} />
                </span>
              )}
              <span className="text-paper">{o.id}</span>
              {o.plain && <span className="ml-2 text-sm text-gold">{o.plain}</span>}
              {o.gloss && <span className="ml-2 text-sm text-paper-dim">{o.gloss}</span>}
            </OptionRow>
          ))}
          {!feature.many && (
            <OptionRow type="radio" name={name} checked={picked.length === 0} onChange={() => setPicked([])}>
              <span className="text-paper-dim">{copy.clear}</span>
            </OptionRow>
          )}
        </div>
      </fieldset>
      {error && (
        // 容器可聚焦但不进 Tab 序；Notice 自带 role=alert
        <div ref={errorRef} tabIndex={-1} className="mt-3 outline-none">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {/* 保存中按钮被禁用、焦点会丢，读屏听不到按钮文字的变化；这里一直挂着的 status 补一句进度 */}
      <p role="status" className="sr-only">
        {busy ? copy.saving : ""}
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button type="submit" loading={busy}>
          {busy ? copy.saving : copy.save}
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          {copy.cancel}
        </Button>
      </div>
    </form>
  );
}
