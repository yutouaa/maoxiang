import type { SpeciesCopy } from "../copy/schema";
import Chip from "../ui/Chip";

/** 依据标签：每个文本块都有。古籍（金边）与推演（灰边）靠文字区分，不只靠颜色 */
export default function BasisTag({ basis, copy }: { basis: "classic" | "derived"; copy: SpeciesCopy["result"]["reading"] }) {
  return (
    <Chip tone={basis === "classic" ? "gold" : "plain"} className="px-2 py-0 text-xs" aria-label={`${copy.basis[basis]}：${copy.basisHint[basis]}`}>
      {copy.basis[basis]}
    </Chip>
  );
}
