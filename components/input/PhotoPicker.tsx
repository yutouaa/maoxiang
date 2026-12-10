"use client";

import { useEffect, useRef, useState } from "react";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import { MAX_INPUT_BYTES, PhotoError, preparePhoto, type PreparedPhoto } from "../photo/prepare";
import { Button } from "../ui/Button";
import InkLoader from "../ui/InkLoader";
import Notice from "../ui/Notice";

type PhotoCopy = SpeciesCopy["input"]["photo"];
type PhotoErrorCopy = SpeciesCopy["input"]["photoErrors"];

/**
 * 选图或拍照。选完立刻在本机处理（转正、压缩、去 EXIF），预览的就是将要上传的副本。
 * 控件本身不上传、不存储；父组件拿到 PreparedPhoto 后决定怎么用。
 */
export default function PhotoPicker({
  value,
  onChange,
  copy,
  errors,
}: {
  value: PreparedPhoto | null;
  onChange: (p: PreparedPhoto | null) => void;
  copy: PhotoCopy;
  errors: PhotoErrorCopy;
}) {
  const chooseRef = useRef<HTMLInputElement>(null);
  const captureRef = useRef<HTMLInputElement>(null);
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

  async function handle(file: File | undefined) {
    if (!file) return;
    const mine = ++seq.current;
    setError(null);
    setBusy(true);
    try {
      const prepared = await preparePhoto(file);
      if (mine !== seq.current || !alive.current) {
        prepared.release();
        return;
      }
      onChange(prepared);
    } catch (err) {
      if (mine !== seq.current || !alive.current) return;
      const code = err instanceof PhotoError ? err.code : "decode_failed";
      setError(fill(errors[code], { max: Math.round(MAX_INPUT_BYTES / 1024 / 1024) }));
    } finally {
      if (mine === seq.current && alive.current) setBusy(false);
    }
  }

  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // 允许再次选同一个文件
    void handle(file);
  }

  function remove() {
    seq.current++;
    setError(null);
    onChange(null);
  }

  return (
    <div>
      <p className="field-label" id="photo-label">
        {copy.label}
      </p>
      <p id="photo-hint" className="mb-3 text-sm leading-6 text-paper-dim">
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

      {value ? (
        <div className="flex items-start gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- blob: 预览，不走图片优化 */}
          <img src={value.url} alt={copy.previewAlt} width={value.width} height={value.height} className="h-28 w-28 rounded-sm border border-(--color-line-strong) object-cover" />
          <div className="min-w-0 flex-1">
            <p role="status" className="text-sm text-gold">
              {copy.ready}
            </p>
            <p className="mt-1 text-sm text-paper-dim" data-testid="photo-size">
              {fill(copy.sizeNote, { width: value.width, height: value.height, kb: Math.max(1, Math.round(value.bytes / 1024)) })}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant="secondary" className="text-base! tracking-[0.15em]!" onClick={() => chooseRef.current?.click()} disabled={busy}>
                {copy.choose}
              </Button>
              <Button variant="ghost" onClick={remove} disabled={busy}>
                {copy.remove}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => chooseRef.current?.click()} disabled={busy} aria-describedby="photo-hint">
            {copy.choose}
          </Button>
          <Button variant="secondary" onClick={() => captureRef.current?.click()} disabled={busy} aria-describedby="photo-hint">
            {copy.capture}
          </Button>
        </div>
      )}

      {busy && <InkLoader label={copy.processing} className="mt-3" />}
      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}
    </div>
  );
}
