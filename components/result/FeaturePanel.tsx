"use client";

import { useCallback, useEffect, useId, useMemo, useReducer, useRef } from "react";
import type { FeaturesJSON, PhotoReason } from "@/lib/contracts";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import PhotoPicker from "../input/PhotoPicker";
import type { PreparedPhoto } from "../photo/prepare";
import Card from "../ui/Card";
import InkLoader from "../ui/InkLoader";
import Notice from "../ui/Notice";
import { FeatureAddPicker, FeatureAddTrigger } from "./FeatureAdd";
import FeatureChips from "./FeatureChips";
import FeatureEditor from "./FeatureEditor";
import type { FeatureVocab } from "./vocab";

type Copy = SpeciesCopy["result"]["features"];
export type Selection = { feature: string; value: string };

/**
 * 编辑状态机：空闲 / 正在选「补哪一项」/ 正在改某一项。
 * 合成一个状态，不会同时出现「选择器开着又在改」这种自相矛盾的组合；via 记着是从芯片还是从选择器进来的，取消时据此退回去。
 */
type Mode =
  | { kind: "idle" }
  | { kind: "adding" }
  | { kind: "editing"; feature: string; via: "chip" | "add"; saving: boolean; error: string | null };

type Action =
  | { type: "open-chip"; feature: string }
  | { type: "open-add" }
  | { type: "pick-add"; feature: string }
  | { type: "cancel" }
  | { type: "save-start" }
  | { type: "save-fail"; message: string }
  | { type: "save-done" };

const IDLE: Mode = { kind: "idle" };
const NOTHING_EDITABLE: ReadonlySet<string> = new Set();

function reduce(state: Mode, action: Action): Mode {
  switch (action.type) {
    case "open-chip":
      if (state.kind === "editing" && state.saving) return state;
      // 再点一次已展开的芯片：收起（展开收起按钮的常规行为）
      if (state.kind === "editing" && state.via === "chip" && state.feature === action.feature) return IDLE;
      return { kind: "editing", feature: action.feature, via: "chip", saving: false, error: null };
    case "open-add":
      return state.kind === "idle" ? { kind: "adding" } : state;
    case "pick-add":
      return { kind: "editing", feature: action.feature, via: "add", saving: false, error: null };
    case "cancel":
      if (state.kind === "adding") return IDLE;
      if (state.kind === "editing" && !state.saving) return state.via === "add" ? { kind: "adding" } : IDLE;
      return state;
    case "save-start":
      return state.kind === "editing" ? { ...state, saving: true, error: null } : state;
    case "save-fail":
      return state.kind === "editing" ? { ...state, saving: false, error: action.message } : state;
    case "save-done":
      return IDLE;
  }
}

/** 在面板里按 data-focus 找一个可聚焦的元素并聚焦；按顺序试，找到第一个为止 */
function focusFirst(root: HTMLElement | null, keys: string[]) {
  if (!root) return;
  const hosts = Array.from(root.querySelectorAll<HTMLElement>("[data-focus]"));
  for (const key of keys) {
    const host = hosts.find((h) => h.dataset.focus === key);
    const target = host?.matches("button") ? host : host?.querySelector<HTMLElement>("button");
    if (target) {
      target.focus();
      return;
    }
  }
}

/**
 * 识别状态：识别中 / ok·partial·manual·rejected 及被拒原因。
 * 外层这个 role=status 一直挂在页面上、内容变了才播报；若让带 role 的节点随结果一起插入，读屏常常一声不吭。
 * 识别中的墨滴不带 label（带了会再套一层 role=status，读两遍）。
 */
function FeatureStatus({
  copy,
  recognizing,
  status,
  reasons,
}: {
  copy: Copy;
  recognizing: boolean;
  status: FeaturesJSON["status"] | undefined;
  reasons: PhotoReason[];
}) {
  return (
    <div role="status">
      {recognizing && (
        <span className="mt-4 inline-flex items-center gap-3">
          <InkLoader />
          <span className="text-sm tracking-[0.2em] text-paper-dim">{copy.recognizing}</span>
        </span>
      )}
      {!recognizing && status && (
        <p className="mt-4 text-sm leading-7 text-paper" data-testid="feature-status" data-status={status}>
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
    </div>
  );
}

/**
 * 面相：识别芯片（可改）、识别失败时的手选兜底、补传照片。
 * 状态：识别中 / 没有照片 / ok·partial·manual·rejected。保存走全量替换（onSave 收到的是最终清单）。
 * 本组件管状态与焦点，芯片、编辑表单、补选入口各是一个小组件（FeatureChips / FeatureEditor / FeatureAdd）。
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
  locked,
  lockedNote,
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
  /** 解读在写或已经写好：面相是它的依据，只能看不能改（服务端同样拒绝） */
  locked: boolean;
  /** 锁住的原因不是解读时（访客），换这句话 */
  lockedNote?: string;
  onUpload: (photo: PreparedPhoto) => void;
  onSave: (selections: Selection[]) => Promise<string | null>;
}) {
  const [mode, dispatch] = useReducer(reduce, IDLE);
  const editorId = `${useId()}-editor`;
  const rootRef = useRef<HTMLDivElement>(null);
  const prevMode = useRef<Mode>(IDLE);

  const items = useMemo(() => features?.features ?? [], [features]);
  const editable = useMemo(() => vocab?.features.filter((f) => f.observable) ?? [], [vocab]);
  const editableIds = useMemo(() => new Set(editable.map((f) => f.id)), [editable]);
  const unset = editable.filter((f) => !items.some((i) => i.feature === f.id));
  const editingFeature = !locked && mode.kind === "editing" ? mode.feature : null;
  const editingDef = editingFeature ? vocab?.features.find((f) => f.id === editingFeature) : undefined;

  // 表单刚关（保存成功、取消、Esc、再点芯片收起）：焦点回到那一枚芯片；它没了（这一项被清空）就回「补选一项」。
  // 选择器关掉也回「补选一项」。从选择器进来的取消会退回选择器，选择器自己接焦点，这里不插手。
  useEffect(() => {
    const prev = prevMode.current;
    prevMode.current = mode;
    if (mode.kind !== "idle") return;
    if (prev.kind === "editing") focusFirst(rootRef.current, [`chip:${prev.feature}`, "add"]);
    else if (prev.kind === "adding") focusFirst(rootRef.current, ["add"]);
  }, [mode]);

  const edit = useCallback((feature: string) => dispatch({ type: "open-chip", feature }), []);
  const cancel = () => dispatch({ type: "cancel" });

  async function save(values: string[]) {
    if (!editingDef) return;
    dispatch({ type: "save-start" });
    const next: Selection[] = [
      ...items.filter((i) => i.feature !== editingDef.id).map((i) => ({ feature: i.feature, value: i.value })),
      ...values.map((value) => ({ feature: editingDef.id, value })),
    ];
    const message = await onSave(next);
    dispatch(message ? { type: "save-fail", message: fill(copy.saveFailed, { message }) } : { type: "save-done" });
  }

  const status = features?.status;
  const reasons = (features?.quality?.reasons ?? []) as PhotoReason[];

  return (
    <Card id="features" title={copy.title}>
      <div ref={rootRef}>
        <p className="text-sm leading-7 text-paper-dim">{locked ? (lockedNote ?? copy.locked) : copy.intro}</p>

        {/* 锁定后不再提「请核对、请补选」这类状态 */}
        <FeatureStatus copy={copy} recognizing={recognizing} status={locked ? undefined : status} reasons={reasons} />

        {/* 识别结果到了会长在这里：先占三枚芯片的位置，结果一到原地换成真芯片 */}
        {recognizing && (
          <div aria-hidden="true" className="mt-4 flex flex-wrap gap-2">
            {[7, 6, 8].map((w, i) => (
              <span key={i} className="skeleton h-11 rounded-full" style={{ width: `${w}rem` }} />
            ))}
          </div>
        )}

        {!recognizing && uploadError && (
          <Notice tone="error" className="mt-4">
            {fill(copy.uploadFailed, { message: uploadError })}
          </Notice>
        )}

        {!recognizing && items.length > 0 && (
          <FeatureChips
            items={items}
            editable={locked ? NOTHING_EDITABLE : editableIds}
            editing={editingFeature}
            editorId={editorId}
            vocab={vocab}
            copy={copy}
            onEdit={edit}
          />
        )}

        {!locked && !recognizing && !features && !uploadError && (
          <p className="mt-4 text-sm leading-7 text-paper-dim">{copy.noPhoto}</p>
        )}

        {!locked && !recognizing && features && items.length === 0 && status !== "rejected" && (
          <p className="mt-3 text-sm text-paper-dim">{copy.empty}</p>
        )}

        {!recognizing && loreCount !== null && loreCount > 0 && (
          <p className="mt-4 text-sm text-gold" data-testid="lore-count">
            {fill(copy.loreCount, { count: loreCount })}
          </p>
        )}

        {!locked && editingDef && vocab && mode.kind === "editing" && (
          <FeatureEditor
            key={editingDef.id}
            id={editorId}
            feature={editingDef}
            residual={vocab.residual}
            current={items.filter((i) => i.feature === editingDef.id).map((i) => i.value)}
            copy={copy}
            busy={mode.saving}
            error={mode.error}
            onSave={save}
            onCancel={cancel}
          />
        )}

        {!locked && !recognizing && !editingDef && vocab && unset.length > 0 && (
          <div className="mt-4">
            {mode.kind === "adding" ? (
              <FeatureAddPicker
                options={unset}
                copy={copy}
                onPick={(feature) => dispatch({ type: "pick-add", feature })}
                onCancel={cancel}
              />
            ) : (
              <FeatureAddTrigger copy={copy} onOpen={() => dispatch({ type: "open-add" })} />
            )}
          </div>
        )}

        {/* 没有识别结果（没传照片、识别失败、被拒）时，可以（重新）上传一张 */}
        {!locked && !recognizing && (!features || status === "manual" || status === "rejected") && (
          <div className="mt-6 border-t border-(--color-line) pt-4">
            <PhotoPicker
              value={null}
              onChange={(p) => p && onUpload(p)}
              copy={{ ...photoCopy, label: status ? copy.photoReplace : copy.photoUpload }}
              errors={photoErrors}
            />
          </div>
        )}
      </div>
    </Card>
  );
}
