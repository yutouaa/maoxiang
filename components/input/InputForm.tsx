"use client";

import { useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type MouseEvent } from "react";
import LoginDialog from "../account/LoginDialog";
import { nameOwnPet, restorePet, swapPet } from "../art/own-pet";
import PetSwapNote from "../art/PetSwapNote";
import { ApiError } from "../api/errors";
import { createReading } from "../api/client";
import { rememberReading } from "../api/local";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import CreditHint, { CreditShortage, isShort, TOP_UP_NOTE } from "../credits/CreditHint";
import { useCredits } from "../credits/useCredits";
import { stashPhoto } from "../photo/store";
import type { PreparedPhoto } from "../photo/prepare";
import { Button } from "../ui/Button";
import ChoiceGroup from "../ui/ChoiceGroup";
import Notice from "../ui/Notice";
import DateSelects from "./DateSelects";
import PhotoPicker from "./PhotoPicker";
import {
  EMPTY_DRAFT,
  NAME_MAX,
  nameLength,
  todayInShanghai,
  validateDraft,
  yearOptions,
  type BirthMode,
  type DateFields,
  type ErrorCode,
  type FieldKey,
  type InputDraft,
  type Sex,
  type Ymd,
} from "./validate";

type Errors = Partial<Record<FieldKey, ErrorCode>>;

const FIELD_ANCHOR: Record<FieldKey, string> = { name: "field-name", birth: "field-birth", home: "field-home" };

/** 名字框每敲一个字，整张表单都会重渲染；单选组包一层 memo，属性不变就不重画 */
const Choices = memo(ChoiceGroup) as typeof ChoiceGroup;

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
  return useMemo(() => {
    if (!key) return null;
    const [year, month, day] = key.split("-").map(Number);
    return { year, month, day };
  }, [key]);
}

export default function InputForm({ species, copy, petCopy }: { species: string; copy: SpeciesCopy["input"]; petCopy: SpeciesCopy["pet"] }) {
  const router = useRouter();
  const today = useToday();
  const [draft, setDraft] = useState<InputDraft>(EMPTY_DRAFT);
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  /** 校验失败的次数：每失败一次，焦点就回到错误摘要一次（同样的错误连点两次也一样） */
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  /** 服务端说要先登录：在原页面弹出登录框 */
  const [needLogin, setNeedLogin] = useState(false);
  /**
   * 点数不够一次解读时，在填表之前就说，放在表单最上面。余额回来得晚、人已经动手填了，就改放在提交按钮上面，
   * 不把正要点的那一项顶下去。交上去才发现不够的，由提交的报错来说（alert），不再另放一条。
   */
  const { credits, refresh: refreshCredits } = useCredits();
  const [touched, setTouched] = useState(false);
  const [shortAt, setShortAt] = useState<"top" | "button" | "alert" | null>(null);
  if (shortAt === null && isShort(credits)) setShortAt(touched ? "button" : "top");
  const summaryRef = useRef<HTMLDivElement>(null);
  const submitErrorRef = useRef<HTMLDivElement>(null);
  /** 同步的防重复提交锁：state 要等重渲染才变，两次点击挤在同一帧里它拦不住 */
  const inFlight = useRef(false);
  /** 还归本组件管的照片副本；移交给结果页之后置空 */
  const ownedPhoto = useRef<PreparedPhoto | null>(null);

  const years = useMemo(() => (today ? yearOptions(today) : []), [today]);

  const patch = useCallback((p: Partial<InputDraft>, clear?: FieldKey[]) => {
    setDraft((d) => ({ ...d, ...p }));
    if (clear?.length) setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !clear.includes(k as FieldKey))));
  }, []);
  const onSex = useCallback((sex: Sex) => patch({ sex }), [patch]);
  const onMode = useCallback((mode: BirthMode) => patch({ mode }, ["birth", "home"]), [patch]);
  const onExactBirth = useCallback((birth: DateFields) => patch({ birth }, ["birth"]), [patch]);
  // 出生年月一变，「到家日不能早于出生年月」的判断也跟着变，两处的错误一起收
  const onYearMonthBirth = useCallback((birth: DateFields) => patch({ birth }, ["birth", "home"]), [patch]);
  const onHome = useCallback((home: DateFields) => patch({ home }, ["home"]), [patch]);

  /**
   * 表单挂上时先认领控件上已有的值。脚本还没到齐时（慢网、慢手机）人可能已经在填名字、点单选了：
   * 水合不改控件上的值，但状态还是初始值，下一次重渲染会把名字盖成空的，单选则停在「界面上选中、状态里没选」。
   * 用回调 ref：它在提交阶段执行，早于任何一次重渲染。下拉不用认领：年份的选项要接管后才有。
   */
  const adoptTyped = useCallback(
    (form: HTMLFormElement | null) => {
      if (!form) return;
      const value = (selector: string) => form.querySelector<HTMLInputElement>(selector)?.value;
      const name = value("#field-name");
      const sex = value('input[name="sex"]:checked') as Sex | undefined;
      const mode = value('input[name="birth-mode"]:checked') as BirthMode | undefined;
      const typed: Partial<InputDraft> = {};
      if (name) typed.name = name;
      if (sex && sex !== EMPTY_DRAFT.sex) typed.sex = sex;
      if (mode && mode !== EMPTY_DRAFT.mode) typed.mode = mode;
      if (Object.keys(typed).length > 0) patch(typed);
      if (form.contains(document.activeElement)) setTouched(true);
    },
    [patch],
  );

  /** 换图或移除：旧副本的 blob: 地址立即回收；画里的那只跟着换、跟着撤 */
  const changePhoto = useCallback(
    (next: PreparedPhoto | null) => {
      ownedPhoto.current?.release();
      ownedPhoto.current = next;
      setPhoto(next);
      void (next ? swapPet(species, next.blob) : restorePet(species));
    },
    [species],
  );
  // 离开输入页而没起盘：把还持有的副本回收掉
  useEffect(
    () => () => {
      ownedPhoto.current?.release();
      ownedPhoto.current = null;
    },
    [],
  );

  // 校验失败：等错误摘要渲染出来，把焦点送过去，读屏与键盘用户才能直接到达
  useEffect(() => {
    if (failedAttempts > 0) summaryRef.current?.focus();
  }, [failedAttempts]);
  // 提交被服务端拒绝：按钮在请求期间是禁用的，焦点早已掉了，把它送到错误提示上（提示紧挨着按钮，Tab 一下就到）
  useEffect(() => {
    if (submitError) submitErrorRef.current?.focus();
  }, [submitError]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void submit();
  }

  async function submit() {
    // 照片还在处理时不提交，否则选了图却被悄悄丢掉
    if (inFlight.current || photoBusy) return;
    setSubmitError(null);
    const result = validateDraft(draft, species, today ?? todayInShanghai());
    if (!result.ok) {
      setErrors(result.errors);
      setFailedAttempts((n) => n + 1);
      return;
    }
    setErrors({});
    inFlight.current = true;
    setSubmitting(true);
    try {
      const created = await createReading(result.input);
      rememberReading({ id: created.id, species, name: result.input.name, deleteToken: created.deleteToken });
      // 照片交给结果页上传识别；这里移交所有权，本组件卸载时不再回收
      if (photo) {
        stashPhoto(created.id, photo);
        nameOwnPet(species, result.input.name);
        ownedPhoto.current = null;
      }
      router.push(`/${encodeURIComponent(species)}/r/${encodeURIComponent(created.id)}`);
    } catch (err) {
      inFlight.current = false;
      setSubmitting(false);
      // 要先登录：弹框登录，登录完接着提交
      if (err instanceof ApiError && err.code === "unauthorized") setNeedLogin(true);
      else {
        if (err instanceof ApiError && err.code === "insufficient_credits") {
          setSubmitError(`${err.message}${TOP_UP_NOTE}`);
          setShortAt((at) => at ?? "alert");
        } else setSubmitError(fill(copy.submitFailed, { message: err instanceof ApiError ? err.message : "请稍后再试。" }));
        void refreshCredits(); // 刚登录的、别处刚用掉的：按钮下面那句跟着更新
      }
    }
  }

  /** 摘要里的链接：把焦点直接送进对应字段（日期是一组下拉，落在第一个上；单靠 #锚点 只会滚过去） */
  function jumpTo(e: MouseEvent<HTMLAnchorElement>, field: FieldKey) {
    const anchor = document.getElementById(FIELD_ANCHOR[field]);
    const target = anchor?.matches("input, select") ? anchor : anchor?.querySelector<HTMLElement>("select, input");
    if (!target) return; // 找不到就交给浏览器按 #锚点 处理
    e.preventDefault();
    target.focus();
  }

  // 名字的长度限制边敲边提示（不设 maxLength：它会静默吞字）；提交后才有的其他错误仍走摘要
  const nameError: ErrorCode | undefined = errors.name ?? (nameLength(draft.name) > NAME_MAX ? "name_too_long" : undefined);
  const errorList = (Object.entries(errors) as Array<[FieldKey, ErrorCode]>).map(([field, code]) => ({ field, text: copy.errors[code] }));
  const dateLabels = copy.birth;
  const modeOptions = useMemo(() => (Object.keys(copy.birth.modes) as BirthMode[]).map((m) => ({ value: m, label: copy.birth.modes[m].label })), [copy.birth.modes]);
  const sexOptions = useMemo(() => (Object.keys(copy.sex.options) as Sex[]).map((s) => ({ value: s, label: copy.sex.options[s] })), [copy.sex.options]);

  return (
    <>
      <form ref={adoptTyped} onSubmit={onSubmit} onFocus={() => setTouched(true)} onPointerDown={() => setTouched(true)} noValidate aria-label={copy.title}>
        {isShort(credits) && shortAt === "top" && <CreditShortage balance={credits.balance} className="mt-3 mb-2" />}
        {errorList.length > 0 && (
          <div ref={summaryRef} tabIndex={-1} className="mt-3 mb-2 outline-none">
            <Notice tone="error" title={fill(copy.formErrorsSummary, { count: errorList.length })}>
              <ul className="list-disc pl-5">
                {errorList.map((e) => (
                  <li key={e.field}>
                    <a href={`#${FIELD_ANCHOR[e.field]}`} onClick={(ev) => jumpTo(ev, e.field)} className="underline decoration-cinnabar-text/45 underline-offset-[6px]">
                      {e.text}
                    </a>
                  </li>
                ))}
              </ul>
            </Notice>
          </div>
        )}

        <div className="slip-row">
          <label className="field-label" htmlFor="field-name">
            {copy.name.label}
          </label>
          <input
            id="field-name"
            // 别叫 name：浏览器会当成「姓名」去自动填充人的名字
            name="pet-name"
            className="field-input"
            value={draft.name}
            onChange={(e) => patch({ name: e.target.value }, ["name"])}
            placeholder={copy.name.placeholder}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            required
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? "name-error name-hint" : "name-hint"}
          />
          <p id="name-hint" className="slip-note">
            {copy.name.hint}
          </p>
          {/* 常驻的播报区：超长提示是边敲边出现的，读屏要靠它才听得到 */}
          <div aria-live="polite">
            {nameError && (
              <p id="name-error" className="slip-note slip-note--error">
                {copy.errors[nameError]}
              </p>
            )}
          </div>
        </div>

        <Choices name="sex" legend={copy.sex.label} options={sexOptions} value={draft.sex} onChange={onSex} />

        <div>
          <Choices
            name="birth-mode"
            legend={copy.birth.label}
            options={modeOptions}
            value={draft.mode}
            onChange={onMode}
            long
            note={copy.birth.modes[draft.mode].hint}
          />

          {/* 换生日模式时，对应的日期选择浮入，不是生硬地换掉；已填的值都留在 draft 里，换回来还在 */}
          <div key={draft.mode} className="swap-in">
            {draft.mode === "exact" && (
              <DateSelects
                id="field-birth"
                legend={dateLabels.birthDate}
                value={draft.birth}
                onChange={onExactBirth}
                years={years}
                parts="ymd"
                labels={dateLabels}
                error={errors.birth && copy.errors[errors.birth]}
              />
            )}
            {draft.mode === "year_month" && (
              <>
                <DateSelects
                  id="field-birth"
                  legend={dateLabels.birthYearMonth}
                  value={draft.birth}
                  onChange={onYearMonthBirth}
                  years={years}
                  parts="ym"
                  labels={dateLabels}
                  error={errors.birth && copy.errors[errors.birth]}
                />
                <DateSelects
                  id="field-home"
                  legend={dateLabels.homeDate}
                  value={draft.home}
                  onChange={onHome}
                  years={years}
                  parts="ymd"
                  labels={dateLabels}
                  error={errors.home && copy.errors[errors.home]}
                />
              </>
            )}
            {draft.mode === "adoption" && (
              <DateSelects
                id="field-home"
                legend={dateLabels.homeDate}
                value={draft.home}
                onChange={onHome}
                years={years}
                parts="ymd"
                labels={dateLabels}
                error={errors.home && copy.errors[errors.home]}
              />
            )}
          </div>

          <details className="cite py-1 text-sm">
            <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-gold">{copy.noHour.summary}</summary>
            <p className="pb-3 leading-7 text-paper-dim">{copy.noHour.body}</p>
          </details>
        </div>

        <div className="pt-5">
          <PhotoPicker value={photo} onChange={changePhoto} onBusyChange={setPhotoBusy} copy={copy.photo} errors={copy.photoErrors} />
          <PetSwapNote species={species} copy={petCopy} className="mt-3" />
        </div>

        {submitError && (
          <div ref={submitErrorRef} tabIndex={-1} className="mt-5 outline-none">
            <Notice tone="error">{submitError}</Notice>
          </div>
        )}

        {isShort(credits) && shortAt === "button" && <CreditShortage balance={credits.balance} className="mt-5" />}

        {/* 请求期间、照片处理期间按钮禁用并转圈；其余时候一直可点，缺什么由错误摘要告诉用户 */}
        <Button type="submit" loading={submitting || photoBusy} sheen={!submitting && !photoBusy} className="mt-7 w-full">
          {submitting ? copy.submitting : copy.submit}
        </Button>
        <CreditHint credits={credits} className="mt-3 text-center text-sm leading-7 text-paper-dim" />
      </form>
      {/* 放在表单外面：登录框里自己有表单，表单不能套表单 */}
      {needLogin && (
        <LoginDialog
          onClose={() => setNeedLogin(false)}
          onSignedIn={() => {
            setNeedLogin(false);
            void submit();
          }}
        />
      )}
    </>
  );
}
