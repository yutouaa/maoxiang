import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { loadCopy } from "@/components/copy/load";
import { pickResultCopy } from "@/components/result/result-copy";
import ResultView from "@/components/result/ResultView";
import { parseVocab } from "@/components/result/vocab-parse";
import { SITE_NAME } from "@/components/site";
import { buildShareMetadata } from "@/lib/card/meta";
import { resolveOrigin } from "@/lib/card/origin";
import { loadCare } from "@/lib/care/load";
import { loadCoatPortraits } from "@/lib/portraits";
import { tryGetSpeciesPack } from "@/lib/species";

type Props = { params: Promise<{ species: string; id: string }> };

// 结果页的内容在浏览器里取（记录由 id 查），页面本身不预渲染具体结果。
// 分享预览（OG 图）指向服务端出的剪影卡；标题与描述用通用文案：服务端这里取不到、也不该带猫名和任何输入。
// 链接可以被转发，但搜索引擎不该收录某个人家的猫（buildShareMetadata 已带 noindex）。
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { species, id } = await params;
  const copy = loadCopy(species);
  if (!copy) return { robots: { index: false, follow: false } };
  return buildShareMetadata({
    origin: resolveOrigin(await headers()),
    species,
    id,
    title: copy.result.meta.title,
    description: copy.result.meta.description,
    siteName: SITE_NAME,
  });
}

export default async function ResultPage({ params }: Props) {
  const { species, id } = await params;
  const copy = loadCopy(species);
  const pack = tryGetSpeciesPack(species);
  if (!copy || !pack) notFound();
  // 特征词表给「识别芯片可改」用；T5 的 features.json 还没有时，芯片只展示、不可改
  const vocab = pack.parts.features ? parseVocab(pack.readJson("features.json")) : null;
  const coats = await loadCoatPortraits(species);
  // key={id}：站内从一条结果跳到另一条时整棵客户端状态重来，不会拿着旧记录的状态去对新编号操作
  // 只传结果页用得到的几块文案：整份 copy 序列化进 HTML 要多出约 3 KB gz（首页、信息页、古籍的文案白传）
  return <ResultView key={id} species={species} id={id} copy={pickResultCopy(copy)} vocab={vocab} coats={coats} care={loadCare(species)} />;
}
