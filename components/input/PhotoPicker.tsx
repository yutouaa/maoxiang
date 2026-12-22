"use client";

import { memo, useEffect, useId, useRef, useState } from "react";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import type { PreparedPhoto } from "../photo/prepare";
import { Button } from "../ui/Button";
import { cx } from "../ui/cx";
import InkLoader from "../ui/InkLoader";
import Notice from "../ui/Notice";

type PhotoCopy = SpeciesCopy["input"]["photo"];
type PhotoErrorCopy = SpeciesCopy["input"]["photoErrors"];
type PrepareModule = typeof import("../photo/prepare");

/**
 * 照片前处理（canvas 重绘、EXIF 解析）只在用户真的选了照片时才用得上，不放进输入页的首包，按需加载。
 * 悬停、聚焦、按下「选择」时就预取：系统相册弹出来再选完图，这点时间足够把它取到，选完图时不会多等。
 */
let prepareModule: Promise<PrepareModule> | null = null;
function loadPrepare(): Promise<PrepareModule> {
  prepareModule ??= import("../photo/prepare").catch((err) => {
    prepareModule = null; // 取失败（比如断网）不记住，下次再试
    throw err;
  });
  return prepareModule;
}
function preloadPrepare() {
  void loadPrepare().catch(() => {});
}

/**
 * 选图或拍照。选完立刻在本机处理（转正、压缩、去 EXIF），预览的就是将要上传的副本。
 * 控件本身不上传、不存储；父组件拿到 PreparedPhoto 后决定怎么用（旧副本的回收也归父组件）。
 * 「选择」按钮在有图、无图两种状态下是同一个节点，换图、处理中焦点都不丢；移除后焦点回到它。
 */
export default memo(function PhotoPicker({
  value,
  onChange,
  onBusyChange,
  copy,
  errors,
}: {
  value: PreparedPhoto | null;
  onChange: (p: PreparedPhoto | null) => void;
  /** 处理开始与结束时通知父组件，让它在照片还没备好时先别提交 */
  onBusyChange?: (busy: boolean) => void;
  copy: PhotoCopy;
  errors: PhotoErrorCopy;
}) {
  const labelId = useId();
  const hintId = useId();
  const chooseRef = useRef<HTMLInputElement>(null);
  const captureRef = useRef<HTMLInputElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 防止「先选 A、后选 B」时 A 处理得慢，结果覆盖了 B
  const seq = useRef(0);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  function setBusyState(next: boolean) {
    setBusy(next);
    onBusyChange?.(next);
  }

  async function handle(file: File | undefined) {
    if (!file) return;
    const mine = ++seq.current;
    setError(null);
    setBusyState(true);
    let mod: PrepareModule | null = null;
    try {
      mod = await loadPrepare();
      const prepared = await mod.preparePhoto(file);
      if (mine !== seq.current || !alive.current) {
        prepared.release();
        return;
      }
      onChange(prepared);
    } catch (err) {
      if (mine !== seq.current || !alive.current) return;
      // mod 为空说明处理模块本身没取到（断网之类），归为处理失败
      const code = !mod ? "encode_failed" : err instanceof mod.PhotoError ? err.code : "decode_failed";
      setError(fill(errors[code], { max: Math.round((mod?.MAX_INPUT_BYTES ?? 0) / 1024 / 1024) }));
    } finally {
      if (mine === seq.current && alive.current) setBusyState(false);
    }
  }

  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // 允许再次选同一个文件
    void handle(file);
  }

  function open(input: HTMLInputElement | null) {
    preloadPrepare();
    input?.click();
  }

  function remove() {
    seq.current++;
    setError(null);
    setBusyState(false);
    onChange(null);
    // 「移除」按钮随即消失，焦点交给仍在的「选择」按钮，键盘与读屏用户不会掉到页面顶部
    actionsRef.current?.querySelector("button")?.focus();
  }

  return (
    <div role="group" aria-labelledby={labelId} aria-describedby={hintId}>
      <p className="field-label" id={labelId}>
        {copy.label}
      </p>
      <p id={hintId} className="mb-3 text-sm leading-6 text-paper-dim">
        {copy.hint}
      </p>

      <input ref={chooseRef} type="file" accept="image/*" className="hidden" tabIndex={-1} aria-hidden="true" onChange={pick} data-testid="photo-input" />
      <input
        ref={captureRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={pick}
      />

      <div className={cx("rounded-[3px] border border-dashed border-(--color-line-strong) bg-ink-3/60 p-4", value && "flex items-start gap-4")}>
        {value && (
          // eslint-disable-next-line @next/next/no-img-element -- blob: 预览，不走图片优化
          <img
            src={value.url}
            alt={copy.previewAlt}
            width={value.width}
            height={value.height}
            decoding="async"
            className="h-28 w-28 shrink-0 rounded-sm border border-(--color-line-strong) object-cover"
          />
        )}
        <div className="min-w-0 flex-1">
          {/* 常驻的状态区：内容从无到有，读屏才会播报「照片已备好」 */}
          <p role="status" className="text-sm text-gold empty:hidden">
            {value ? copy.ready : null}
          </p>
          {value && (
            <p className="mt-1 text-sm text-paper-dim" data-testid="photo-size">
              {fill(copy.sizeNote, { width: value.width, height: value.height, kb: Math.max(1, Math.round(value.bytes / 1024)) })}
            </p>
          )}
          <div
            ref={actionsRef}
            className={cx("flex flex-wrap gap-x-3 gap-y-2", value && "mt-2")}
            onPointerEnter={preloadPrepare}
            onFocus={preloadPrepare}
          >
            <Button variant="secondary" className={value ? "text-base! tracking-[0.15em]!" : undefined} onClick={() => open(chooseRef.current)}>
              {copy.choose}
            </Button>
            {/* 「拍照」靠 capture 唤起相机，只有手机、平板这类触控设备上才有意义；电脑上它只会弹出和「选择照片」一样的文件框 */}
            {!value && (
              <Button variant="secondary" className="hidden! any-pointer-coarse:inline-flex!" onClick={() => open(captureRef.current)}>
                {copy.capture}
              </Button>
            )}
            {value && (
              <Button variant="ghost" onClick={remove}>
                {copy.remove}
              </Button>
            )}
          </div>
        </div>
      </div>

      {busy && <InkLoader label={copy.processing} className="mt-3" />}
      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}
    </div>
  );
});
