import Link from "next/link";
import type { FeaturesJSON } from "@/lib/contracts";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import { Button } from "../ui/Button";
import { findAtom, type FeatureVocab } from "./vocab";

type ReadingCopy = SpeciesCopy["result"]["reading"];

/**
 * 窄屏的「生成解读」：单列排版里解读卡排在盘面、流年流月、面相之后，要滑好几屏才够得着，所以吸在屏幕底部。
 * 宽屏两栏时解读卡本来就在眼前，按钮留在卡里（两处按断点二选一，页面上任何时候只有一个「生成解读」）。
 * 生成后面相就锁定了，所以上面一行写明现在按哪些面相写，并给回去改的链接。
 */
export default function GenerateBar({
  features,
  vocab,
  recognizing,
  copy,
  checking,
  onGenerate,
}: {
  features: FeaturesJSON | null;
  vocab: FeatureVocab | null;
  recognizing: boolean;
  copy: ReadingCopy;
  /** 点了，正等服务端答应，还没开始写 */
  checking: boolean;
  onGenerate: () => void;
}) {
  const values = features?.features.map((f) => findAtom(vocab, f.feature, f.value)?.plain ?? f.value) ?? [];
  const summary = recognizing ? copy.bar.recognizing : values.length > 0 ? fill(copy.bar.features, { list: values.join(" · ") }) : copy.bar.none;
  return (
    <div className="generate-bar on-deep sticky bottom-0 z-20 -mx-5 mt-6 px-5 pt-1 pb-3 sm:-mx-8 sm:px-8 lg:hidden" data-testid="generate-bar">
      <div className="flex min-h-11 items-center justify-between gap-3 text-note text-paper-dim">
        <span className="min-w-0 truncate">{summary}</span>
        {!recognizing && (
          // 用 Link 不用 <a>，原因见 LoreList 的目录
          <Link href="#features" className="inline-flex min-h-11 shrink-0 items-center text-gold underline underline-offset-4">
            {values.length > 0 ? copy.bar.review : copy.bar.pick}
          </Link>
        )}
      </div>
      <Button className="w-full" disabled={recognizing} loading={checking} onClick={onGenerate}>
        {copy.generate}
      </Button>
    </div>
  );
}
