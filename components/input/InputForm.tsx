"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { ApiError } from "../api/errors";
import { createReading } from "../api/client";
import { rememberReading } from "../api/local";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import { stashPhoto } from "../photo/store";
import type { PreparedPhoto } from "../photo/prepare";
import { Button } from "../ui/Button";
import ChoiceGroup from "../ui/ChoiceGroup";
import Notice from "../ui/Notice";
import DateSelects from "./DateSelects";
import PhotoPicker from "./PhotoPicker";
import {
  EMPTY_DRAFT,
  todayInShanghai,
  validateDraft,
  yearOptions,
  type BirthMode,
  type ErrorCode,
  type FieldKey,
  type InputDraft,
  type Sex,
  type Ymd,
} from "./validate";

/** 今天的日期键。服务端与水合时返回 null（静态页不能把构建当天写进 HTML），挂载后才有值 */
function subscribeNever(): () => void {
  return () => {};
}
function clientTodayKey(): string {
  const t = todayInShanghai();
  return `${t.year}-${t.month}-${t.day}`;
}
function useToday(): Ymd | null {
  const key = useSyncExternalStore(subscribeNever, clientTodayKey, () => null);
  if (!key) return null;
  const [year, month, day] = key.split("-").map(Number);
  return { year, month, day };
}

export default function InputForm({ species, copy }: { species: string; copy: SpeciesCopy["input"] }) {
  const router = useRouter();
  const today = useToday();
  const [draft, setDraft] = useState<InputDraft>(EMPTY_DRAFT);
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [errors, setErrors] = useState<Partial<Record<FieldKey, ErrorCode>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);

  const years = today ? yearOptions(today) : [];

  function patch(p: Partial<InputDraft>, clear?: FieldKey[]) {
    setDraft((d) => ({ ...d, ...p }));
    if (clear?.length) setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !clear.includes(k as FieldKey))));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitError(null);
    const result = validateDraft(draft, species, today ?? todayInShanghai());
    if (!result.ok) {
      setErrors(result.errors);
      // 等错误摘要渲染出来再聚焦，读屏与键盘用户才能直接到达
      setTimeout(() => summaryRef.current?.focus(), 0);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      const created = await createReading(result.input);
      rememberReading({ id: created.id, species, name: result.input.name, deleteToken: created.deleteToken });
      // 照片交给结果页上传识别；这里移交所有权，本组件卸载时不再回收
      if (photo) stashPhoto(created.id, photo);
      router.push(`/${encodeURIComponent(species)}/r/${encodeURIComponent(created.id)}`);
    } catch (err) {
      setSubmitting(false);
      setSubmitError(fill(copy.submitFailed, { message: err instanceof ApiError ? err.message : "请稍后再试。" }));
    }
  }

  const message = (code?: ErrorCode) => (code ? copy.errors[code] : undefined);
  const errorList = (Object.entries(errors) as Array<[FieldKey, ErrorCode]>).map(([field, code]) => ({ field, text: copy.errors[code] }));
  const dateLabels = copy.birth;
  const modeOptions = (Object.keys(copy.birth.modes) as BirthMode[]).map((m) => ({ value: m, label: copy.birth.modes[m].label }));
  const sexOptions = (Object.keys(copy.sex.options) as Sex[]).map((s) => ({ value: s, label: copy.sex.options[s] }));
  const FIELD_ANCHOR: Record<FieldKey, string> = { name: "field-name", birth: "field-birth", home: "field-home" };
  /** 表单各块依次浮现，每块间隔 70 ms */
  const step = (i: number, extra = "") => ({ className: `reveal ${extra}`.trim(), style: { "--i": i + 2 } as CSSProperties });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-8" aria-label={copy.title}>
      {errorList.length > 0 && (
        <div ref={summaryRef} tabIndex={-1} className="outline-none">
          <Notice tone="error" title={fill(copy.formErrorsSummary, { count: errorList.length })}>
            <ul className="list-disc pl-5">
              {errorList.map((e) => (
                <li key={e.field}>
                  <a href={`#${FIELD_ANCHOR[e.field]}`} className="underline underline-offset-4">
                    {e.text}
                  </a>
                </li>
              ))}
            </ul>
          </Notice>
        </div>
      )}

      <div {...step(0)}>
        <label className="field-label" htmlFor="field-name">
          {copy.name.label}
        </label>
        <input
          id="field-name"
          name="name"
          className="field-input"
          value={draft.name}
          onChange={(e) => patch({ name: e.target.value }, ["name"])}
          placeholder={copy.name.placeholder}
          autoComplete="off"
          // 名字最长 12 个字；不设 maxLength，超长交给校验给出明确提示（maxLength 会静默吞掉输入）
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? "name-error name-hint" : "name-hint"}
        />
        <p id="name-hint" className="mt-2 text-sm text-paper-dim">
          {copy.name.hint}
        </p>
        {errors.name && (
          <p id="name-error" className="mt-1 text-sm text-cinnabar-text">
            {message(errors.name)}
          </p>
        )}
      </div>

      <div {...step(1)}>
        <ChoiceGroup name="sex" legend={copy.sex.label} options={sexOptions} value={draft.sex} onChange={(sex) => patch({ sex })} />
      </div>

      <div {...step(2, "space-y-5")}>
        <ChoiceGroup
          name="birth-mode"
          legend={copy.birth.label}
          options={modeOptions}
          value={draft.mode}
          onChange={(mode) => patch({ mode }, ["birth", "home"])}
          columns="stack"
          describedBy="mode-hint"
        />
        <p id="mode-hint" className="text-sm leading-6 text-paper-dim">
          {copy.birth.modes[draft.mode].hint}
        </p>

        {/* 换生日模式时，对应的日期选择浮入，不是生硬地换掉 */}
        <div key={draft.mode} className="swap-in space-y-5">
          {draft.mode === "exact" && (
            <DateSelects
              id="field-birth"
              legend={dateLabels.birthDate}
              value={draft.birth}
              onChange={(birth) => patch({ birth }, ["birth"])}
              years={years}
              parts="ymd"
              labels={dateLabels}
              error={message(errors.birth)}
            />
          )}
          {draft.mode === "year_month" && (
            <>
              <DateSelects
                id="field-birth"
                legend={dateLabels.birthYearMonth}
                value={draft.birth}
                onChange={(birth) => patch({ birth }, ["birth", "home"])}
                years={years}
                parts="ym"
                labels={dateLabels}
                error={message(errors.birth)}
              />
              <DateSelects
                id="field-home"
                legend={dateLabels.homeDate}
                value={draft.home}
                onChange={(home) => patch({ home }, ["home"])}
                years={years}
                parts="ymd"
                labels={dateLabels}
                error={message(errors.home)}
              />
            </>
          )}
          {draft.mode === "adoption" && (
            <DateSelects
              id="field-home"
              legend={dateLabels.homeDate}
              value={draft.home}
              onChange={(home) => patch({ home }, ["home"])}
              years={years}
              parts="ymd"
              labels={dateLabels}
              error={message(errors.home)}
            />
          )}
        </div>

        <details className="rounded-sm border border-(--color-line) px-4 py-1 text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center text-gold">{copy.noHour.summary}</summary>
          <p className="pb-3 leading-7 text-paper-dim">{copy.noHour.body}</p>
        </details>
      </div>

      <div {...step(3)}>
        <PhotoPicker value={photo} onChange={setPhoto} copy={copy.photo} errors={copy.photoErrors} />
      </div>

      {submitError && <Notice tone="error">{submitError}</Notice>}

      <div {...step(4)}>
        <Button type="submit" loading={submitting} sheen={!submitting} className="w-full">
          {submitting ? copy.submitting : copy.submit}
        </Button>
      </div>
    </form>
  );
}
