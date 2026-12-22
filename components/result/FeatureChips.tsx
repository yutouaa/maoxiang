import { memo, useId, type CSSProperties } from "react";
import type { FeaturesJSON } from "@/lib/contracts";
import type { SpeciesCopy } from "../copy/schema";
import Chip from "../ui/Chip";
import Swatch from "./Swatch";
import { findAtom, type FeatureAtom, type FeatureVocab } from "./vocab";

type Copy = SpeciesCopy["result"]["features"];
type Item = FeaturesJSON["features"][number];

/** 低于它的模型识别结果标「待核对」 */
const LOW_CONFIDENCE = 0.6;

/**
 * 来源标记。三种来源都有文字，不靠颜色区分：已手选、待核对写在芯片上；
 * 普通的模型识别不占版面，只给读屏补一句「AI 识别」。
 */
function SourceMark({ id, item, low, copy }: { id: string; item: Item; low: boolean; copy: Copy }) {
  if (item.source === "user") {
    return (
      <span id={id} className="text-xs text-paper-dim">
        {copy.chip.user}
      </span>
    );
  }
  if (low) {
    return (
      <span id={id} className="text-xs text-cinnabar-text">
        {copy.chip.lowConfidence}
      </span>
    );
  }
  return (
    <span id={id} className="sr-only">
      {copy.chip.model}
    </span>
  );
}

/**
 * 一枚芯片。可改的是展开按钮：名字沿用「修改：特征，取值」，来源标记经 aria-describedby 补在后面
 * （aria-label 会盖掉按钮里的文字，标记不挂上去读屏就听不到）；
 * 展开后的表单用 aria-controls 指过去。不可改的就是静态芯片，标记直接在文字里。
 * memo：改一枚芯片只动展开状态，不会让其余芯片重渲染（onEdit 要保持引用稳定）。
 */
const FeatureChip = memo(function FeatureChip({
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
  const markId = useId();
  const low = item.source === "model" && item.confidence < LOW_CONFIDENCE;
  const tone = low ? "cinnabar" : "gold";
  const label = (
    <>
      {atom?.swatch && <Swatch colors={atom.swatch} />}
      {item.feature}：{item.value}
      {/* 空格是给文字内容的：芯片是弹性布局，看不出它，但可及名称要和文字内容对得上 */}
      {atom?.plain && " "}
      {atom?.plain && <span className="text-xs text-paper-dim">{atom.plain}</span>}
      <SourceMark id={markId} item={item} low={low} copy={copy} />
    </>
  );
  return (
    // data-focus：保存或取消后，外层按它找回焦点该回到的芯片
    <li data-focus={`chip:${item.feature}`} className="ink-in" style={{ "--i": Math.min(index, 8) } as CSSProperties}>
      {editable ? (
        <Chip
          tone={tone}
          onClick={() => onEdit(item.feature)}
          aria-expanded={expanded}
          aria-controls={expanded ? controls : undefined}
          aria-label={`${copy.edit}：${item.feature}，${item.value}${atom?.plain ? ` ${atom.plain}` : ""}`}
          aria-describedby={markId}
        >
          {label}
        </Chip>
      ) : (
        <Chip tone={tone}>{label}</Chip>
      )}
    </li>
  );
});

/** 识别出来的特征芯片。editable：哪些特征可以改（词表里「照片可观察」的）；editing：正在改的那一项 */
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
    <ul className="mt-4 flex flex-wrap gap-2" aria-label={copy.title}>
      {items.map((item, index) => (
        <FeatureChip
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
