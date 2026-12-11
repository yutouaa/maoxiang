import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadCopy } from "@/components/copy/load";
import ResultView from "@/components/result/ResultView";
import { parseVocab } from "@/components/result/vocab";
import { tryGetSpeciesPack } from "@/lib/species";

type Props = { params: Promise<{ species: string; id: string }> };

// 结果页的内容在浏览器里取（记录由 id 查），页面本身不预渲染具体结果；
// 链接可以被转发，但搜索引擎不该收录某个人家的猫。
export const metadata: Metadata = { title: "命盘", robots: { index: false, follow: false } };

export default async function ResultPage({ params }: Props) {
  const { species, id } = await params;
  const copy = loadCopy(species);
  const pack = tryGetSpeciesPack(species);
  if (!copy || !pack) notFound();
  // 特征词表给「识别芯片可改」用；T5 的 features.json 还没有时，芯片只展示、不可改
  const vocab = pack.parts.features ? parseVocab(pack.readJson("features.json")) : null;
  return <ResultView species={species} id={id} copy={copy} vocab={vocab} />;
}
