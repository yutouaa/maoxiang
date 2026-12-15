import type { SpeciesCopy } from "../copy/schema";
import Chip from "../ui/Chip";

/**
 * 依据标签：每个文本块都有。古籍（金边）与推演（灰边）靠文字区分，不只靠颜色。
 * 只读的状态提示，用小方标（variant="tag"），不做成能点的药丸。
 */
export default function BasisTag({ basis, copy }: { basis: "classic" | "derived"; copy: SpeciesCopy["result"]["reading"] }) {
  return (
    <Chip variant="tag" tone={basis === "classic" ? "gold" : "plain"} className="swap-in">
      {copy.basis[basis]}
      {/* 静态的 span 不能带 aria-label，说明文字用只给读屏的文本补上 */}
      <span className="sr-only">：{copy.basisHint[basis]}</span>
    </Chip>
  );
}
