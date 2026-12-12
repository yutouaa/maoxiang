"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { FeaturesJSON, PhotoReason } from "@/lib/contracts";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import PhotoPicker from "../input/PhotoPicker";
import type { PreparedPhoto } from "../photo/prepare";
import { Button } from "../ui/Button";
import Card from "../ui/Card";
import Chip from "../ui/Chip";
import InkLoader from "../ui/InkLoader";
import Notice from "../ui/Notice";
import type { FeatureVocab } from "./vocab";

type Copy = SpeciesCopy["result"]["features"];
export type Selection = { feature: string; value: string };

/** 低于它的模型识别结果标「待核对」 */
const LOW_CONFIDENCE = 0.6;

function groupByFeature(features: FeaturesJSON["features"]): Map<string, FeaturesJSON["features"]> {
  const map = new Map<string, FeaturesJSON["features"]>();
  for (const f of features) map.set(f.feature, [...(map.get(f.feature) ?? []), f]);
  return map;
}

function FeatureEditor({
  feature,
  vocab,
  current,
  copy,
  busy,
  error,
  onSave,
  onCancel,
}: {
  feature: FeatureVocab["features"][number];
  vocab: FeatureVocab;
  current: string[];
  copy: Copy;
  busy: boolean;
  error: string | null;
  onSave: (values: string[]) => void;
  onCancel: () => void;
}) {
  const [picked, setPicked] = useState<string[]>(current);
  const headingRef = useRef<HTMLLegendElement>(null);
  useEffect(() => headingRef.current?.focus(), []);

  const options = [...feature.atoms, { id: vocab.residual, gloss: undefined as string | undefined }];
  const toggle = (id: string) =>
    setPicked((p) => (feature.many ? (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]) : [id]));

  return (
    <form
      className="mt-4 rounded-sm border border-gold bg-ink-3 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(picked);
      }}
    >
      <fieldset className="min-w-0 border-0 p-0" disabled={busy}>
        <legend ref={headingRef} tabIndex={-1} className="font-kai text-lg tracking-[0.1em] text-gold outline-none">
          {fill(copy.editTitle, { feature: feature.id })}
        </legend>
        <p className="mt-1 text-sm text-paper-dim">{copy.pickOne}</p>
        <div className="mt-3 space-y-1">
          {options.map((o) => (
            <label key={o.id} className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5">
              <input
                type={feature.many ? "checkbox" : "radio"}
                name={`edit-${feature.id}`}
                checked={picked.includes(o.id)}
                onChange={() => toggle(o.id)}
                className="mt-1.5 h-4 w-4 accent-(--color-cinnabar)"
              />
              <span className="leading-7">
                <span className="text-paper">{o.id}</span>
                {o.gloss && <span className="ml-2 text-sm text-paper-dim">{o.gloss}</span>}
              </span>
            </label>
          ))}
          {!feature.many && (
            <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1.5">
              <input
                type="radio"
                name={`edit-${feature.id}`}
                checked={picked.length === 0}
                onChange={() => setPicked([])}
                className="h-4 w-4 accent-(--color-cinnabar)"
              />
              <span className="text-paper-dim">{copy.clear}</span>
            </label>
          )}
        </div>
      </fieldset>
      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}
      <div className="mt-4 flex gap-3">
        <Button type="submit" loading={busy} className="px-6!">
          {busy ? copy.saving : copy.save}
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          {copy.cancel}
        </Button>
      </div>
    </form>
  );
}

/**
 * 面相：识别芯片（可改）、识别失败时的手选兜底、补传照片。
 * 状态：识别中 / 没有照片 / ok·partial·manual·rejected。保存走全量替换（onSave 收到的是最终清单）。
 */
export default function FeaturePanel({
  copy,
  photoCopy,
  photoErrors,
  features,
  recognizing,
  uploadError,
  vocab,
  loreCount,
  busy,
  onUpload,
  onSave,
}: {
  copy: Copy;
  photoCopy: SpeciesCopy["input"]["photo"];
  photoErrors: SpeciesCopy["input"]["photoErrors"];
  features: FeaturesJSON | null;
  recognizing: boolean;
  uploadError: string | null;
  vocab: FeatureVocab | null;
  loreCount: number | null;
  busy: boolean;
  onUpload: (photo: PreparedPhoto) => void;
  onSave: (selections: Selection[]) => Promise<string | null>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const items = features?.features ?? [];
  const grouped = groupByFeature(items);
  const editable = vocab?.features.filter((f) => f.observable) ?? [];
  const unset = editable.filter((f) => !grouped.has(f.id));
  const editingDef = editing ? vocab?.features.find((f) => f.id === editing) : undefined;

  async function save(values: string[]) {
    if (!editingDef) return;
    setSaving(true);
    setSaveError(null);
    const next: Selection[] = [
      ...items.filter((i) => i.feature !== editingDef.id).map((i) => ({ feature: i.feature, value: i.value })),
      ...values.map((value) => ({ feature: editingDef.id, value })),
    ];
    const message = await onSave(next);
    setSaving(false);
    if (message) setSaveError(fill(copy.saveFailed, { message }));
    else {
      setEditing(null);
      setAdding(false);
    }
  }

  const status = features?.status;
  const reasons = (features?.quality?.reasons ?? []) as PhotoReason[];

  return (
    <Card id="features" title={copy.title}>
      <p className="text-sm leading-7 text-paper-dim">{copy.intro}</p>

      {recognizing && (
        <>
          <InkLoader label={copy.recognizing} className="mt-4" />
          {/* 识别结果到了会长在这里：先占三枚芯片的位置，结果一到原地换成真芯片 */}
          <div aria-hidden="true" className="mt-4 flex flex-wrap gap-2">
            {[7, 6, 8].map((w, i) => (
              <span key={i} className="skeleton h-9 rounded-full" style={{ width: `${w}rem` }} />
            ))}
          </div>
        </>
      )}

      {!recognizing && uploadError && (
        <Notice tone="error" className="mt-4">
          {fill(copy.uploadFailed, { message: uploadError })}
        </Notice>
      )}

      {!recognizing && status && (
        <p role="status" className="mt-4 text-sm leading-7 text-paper" data-testid="feature-status" data-status={status}>
          {copy.status[status]}
        </p>
      )}

      {!recognizing && status === "rejected" && (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-7 text-paper">
          {(reasons.length > 0 ? reasons : [null]).map((r) => (
            <li key={r ?? "fallback"}>{r ? (copy.reasons[r] ?? copy.reasonFallback) : copy.reasonFallback}</li>
          ))}
        </ul>
      )}

      {!recognizing && items.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2" aria-label={copy.title}>
          {items.map((it, idx) => {
            const canEdit = Boolean(vocab?.features.some((f) => f.id === it.feature && f.observable));
            const low = it.source === "model" && it.confidence < LOW_CONFIDENCE;
            const label = (
              <>
                {it.feature}：{it.value}
                {it.source === "user" && <span className="text-xs text-paper-dim">　{copy.chip.user}</span>}
                {low && <span className="text-xs text-cinnabar-text">　{copy.chip.lowConfidence}</span>}
              </>
            );
            return (
              <li key={`${it.feature}-${it.value}`} className="ink-in" style={{ "--i": Math.min(idx, 8) } as CSSProperties}>
                {canEdit ? (
                  <Chip
                    tone={low ? "cinnabar" : "gold"}
                    onClick={() => {
                      setEditing(it.feature);
                      setAdding(false);
                      setSaveError(null);
                    }}
                    aria-haspopup="dialog"
                    aria-expanded={editing === it.feature}
                    aria-label={`${copy.edit}：${it.feature}，${it.value}`}
                  >
                    {label}
                  </Chip>
                ) : (
                  <Chip tone={low ? "cinnabar" : "gold"}>{label}</Chip>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!recognizing && !features && !uploadError && <p className="mt-4 text-sm leading-7 text-paper-dim">{copy.noPhoto}</p>}

      {!recognizing && features && items.length === 0 && status !== "rejected" && (
        <p className="mt-3 text-sm text-paper-dim">{copy.empty}</p>
      )}

      {!recognizing && loreCount !== null && loreCount > 0 && (
        <p className="mt-4 text-sm text-gold" data-testid="lore-count">
          {fill(copy.loreCount, { count: loreCount })}
        </p>
      )}

      {editingDef && vocab && (
        <FeatureEditor
          key={editingDef.id}
          feature={editingDef}
          vocab={vocab}
          current={(grouped.get(editingDef.id) ?? []).map((i) => i.value)}
          copy={copy}
          busy={saving}
          error={saveError}
          onSave={save}
          onCancel={() => setEditing(null)}
        />
      )}

      {!recognizing && !editingDef && vocab && unset.length > 0 && (
        <div className="mt-4">
          {adding ? (
            <div className="rounded-sm border border-(--color-line) p-3">
              <label className="field-label" htmlFor="add-feature">
                {copy.addPick}
              </label>
              <select
                id="add-feature"
                className="field-input"
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) {
                    setEditing(e.target.value);
                    setSaveError(null);
                  }
                }}
              >
                <option value="" disabled>
                  —
                </option>
                {unset.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.id}
                  </option>
                ))}
              </select>
              <Button variant="ghost" onClick={() => setAdding(false)} className="mt-2">
                {copy.cancel}
              </Button>
            </div>
          ) : (
            <Button variant="secondary" onClick={() => setAdding(true)} disabled={busy} className="text-base! tracking-[0.15em]!">
              {copy.add}
            </Button>
          )}
        </div>
      )}

      {/* 没有识别结果（没传照片、识别失败、被拒）时，可以（重新）上传一张 */}
      {!recognizing && (!features || status === "manual" || status === "rejected") && (
        <div className="mt-6 border-t border-(--color-line) pt-4">
          <PhotoPicker
            value={null}
            onChange={(p) => p && onUpload(p)}
            copy={{ ...photoCopy, label: status ? copy.photoReplace : copy.photoUpload }}
            errors={photoErrors}
          />
        </div>
      )}
    </Card>
  );
}
