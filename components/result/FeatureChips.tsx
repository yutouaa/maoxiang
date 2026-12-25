import { memo, type CSSProperties } from "react";
import type { FeaturesJSON } from "@/lib/contracts";
import type { SpeciesCopy } from "../copy/schema";
import Swatch from "./Swatch";
import { findAtom, type FeatureAtom, type FeatureVocab } from "./vocab";

type Copy = SpeciesCopy["result"]["features"];
type Item = FeaturesJSON["features"][number];

/** 低于它的模型识别结果标「待核对」 */
const LOW_CONFIDENCE = 0.6;

/**
 * 来源标记。三种来源都有文字，不靠颜色区分：已手选、待核对写在行里；
 * 普通的模型识别不占版面，只给读屏补一句「AI 识别」。
 */
function SourceMark({ item, low, copy }: { item: Item; low: boolean; copy: Copy }) {
  if (item.source === "user") {
    return (
      <span className="text-note text-paper-dim">
        {copy.chip.user}
      </span>
    );
  }
  if (low) {
    return (
      <span className="text-note text-cinnabar-text">
        {copy.chip.lowConfidence}
      </span>
    );
  }
  return (
    <span className="sr-only">
      {copy.chip.model}
    </span>
  );
}

/**
 * 清单里的一行：项目、色样、取值（带白话叫法）、来源、「修改」。列宽固定，有没有色样、白话，各行的字都在同一条线上。
 * 可改的整行是展开按钮，名字就是行里看得见的字，读作「毛色：纯白 通身白，已手选，修改」，语音控制照着念也点得到；
 * 展开后的表单用 aria-controls 指过去。不可改的就是静态的一行，标记直接在文字里。
 * memo：改一行只动展开状态，不会让其余行重渲染（onEdit 要保持引用稳定）。
 */
const FeatureRow = memo(function FeatureRow({
  item,
  index,
  editable,
  expanded,
  controls,
  atom,
  copy,
  onEdit,
}: {
  item: Item;
  /** 词表里这个取值的白话叫法与色样 */
  atom: FeatureAtom | undefined;
  index: number;
  editable: boolean;
  expanded: boolean;
  /** 展开后表单的 id；只在展开时挂上，免得 aria-controls 指向不存在的节点 */
  controls: string;
  copy: Copy;
  onEdit: (feature: string) => void;
}) {
  const low = item.source === "model" && item.confidence < LOW_CONFIDENCE;
  const cells = (
    <>
      {/* 冒号、逗号是给读屏断句的，画面上靠列宽分开 */}
      <span className="feature-row__name">
        {item.feature}
        <span className="sr-only">：</span>
      </span>
      <span className="feature-row__swatch">{atom?.swatch && <Swatch colors={atom.swatch} />}</span>
      <span className="feature-row__value">
        <strong>{item.value}</strong>
        {atom?.plain && " "}
        {atom?.plain && <span className="text-paper-dim">{atom.plain}</span>}
        <span className="sr-only">，</span>
      </span>
      <SourceMark item={item} low={low} copy={copy} />
    </>
  );
  return (
    // data-focus：保存或取消后，外层按它找回焦点该回到的那一行
    <li data-focus={`chip:${item.feature}`} className="ink-in" style={{ "--i": Math.min(index, 8) } as CSSProperties}>
      {editable ? (
        <button
          type="button"
          className="feature-row"
          onClick={() => onEdit(item.feature)}
          aria-expanded={expanded}
          aria-controls={expanded ? controls : undefined}
        >
          {cells}
          <span className="feature-row__edit">
            <span className="sr-only">，</span>
            {copy.edit}
          </span>
        </button>
      ) : (
        <div className="feature-row">{cells}</div>
      )}
    </li>
  );
});

/** 识别出来的面相清单。editable：哪些特征可以改（词表里「照片可观察」的）；editing：正在改的那一项 */
export default function FeatureChips({
  items,
  editable,
  editing,
  editorId,
  vocab,
  copy,
  onEdit,
}: {
  items: Item[];
  vocab: FeatureVocab | null;
  editable: ReadonlySet<string>;
  editing: string | null;
  editorId: string;
  copy: Copy;
  onEdit: (feature: string) => void;
}) {
  return (
    <ul className="fade-rows mt-4" aria-label={copy.title}>
      {items.map((item, index) => (
        <FeatureRow
          key={`${item.feature}-${item.value}`}
          item={item}
          index={index}
          atom={findAtom(vocab, item.feature, item.value)}
          editable={editable.has(item.feature)}
          expanded={editing === item.feature}
          controls={editorId}
          copy={copy}
          onEdit={onEdit}
        />
      ))}
    </ul>
  );
}
