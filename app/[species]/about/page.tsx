import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Credits from "@/components/info/Credits";
import InfoPage from "@/components/info/InfoPage";
import { loadCopy } from "@/components/copy/load";
import { loadPortraits } from "@/lib/portraits";

type Props = { params: Promise<{ species: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { species } = await params;
  const copy = loadCopy(species);
  return copy ? { title: copy.info.about.title, description: copy.info.about.description } : {};
}

/** 关于本站：纯静态文本，文案在 species/<id>/copy.json 的 info.about；末尾列出画面与照片的出处 */
export default async function AboutPage({ params }: Props) {
  const { species } = await params;
  const copy = loadCopy(species);
  if (!copy) notFound();
  const { about } = copy.info;
  return (
    <InfoPage title={about.title} lead={about.lead} sections={about.sections} backHref={`/${species}`} backLabel={copy.info.back}>
      <Credits photos={loadPortraits(species)?.photos ?? []} />
    </InfoPage>
  );
}
