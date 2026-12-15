import type { Metadata } from "next";
import { notFound } from "next/navigation";
import InfoPage from "@/components/info/InfoPage";
import { loadCopy } from "@/components/copy/load";
import { LEGAL_SECTION_KEYS } from "@/components/copy/schema";

type Props = { params: Promise<{ species: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { species } = await params;
  const copy = loadCopy(species);
  return copy ? { title: copy.info.legal.title, description: copy.info.legal.description } : {};
}

/** 免责声明与隐私说明（一页）：纯静态文本，不放运营方信息字段 */
export default async function LegalPage({ params }: Props) {
  const { species } = await params;
  const copy = loadCopy(species);
  if (!copy) notFound();
  const { legal } = copy.info;
  const sections = LEGAL_SECTION_KEYS.map((key) => ({ id: key, ...legal.sections[key] }));
  return <InfoPage title={legal.title} lead={legal.lead} sections={sections} backHref={`/${species}`} backLabel={copy.info.back} />;
}
