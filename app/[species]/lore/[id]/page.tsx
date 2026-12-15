import type { Metadata } from "next";
import { notFound } from "next/navigation";
import LoreEntryView from "@/components/lore/LoreEntryView";
import { loadDisplayLore } from "@/components/lore/load";
import { entryPageDescription, entryPageTitle } from "@/components/lore/meta";
import { listCopySpecies, loadCopy } from "@/components/copy/load";

type Props = { params: Promise<{ species: string; id: string }> };

/** 每个物种每条可展示的古籍条目一页；其余编号一律 404（隐藏与贬义的条目没有页面） */
export const dynamicParams = false;

export function generateStaticParams() {
  return listCopySpecies().flatMap((species) => (loadDisplayLore(species)?.entries ?? []).map((e) => ({ species, id: e.id })));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { species, id } = await params;
  const entry = loadDisplayLore(species)?.byId.get(id);
  return entry ? { title: entryPageTitle(entry), description: entryPageDescription(entry) } : {};
}

export default async function LoreEntryPage({ params }: Props) {
  const { species, id } = await params;
  const copy = loadCopy(species);
  const index = loadDisplayLore(species);
  const entry = index?.byId.get(id);
  if (!copy || !index || !entry) notFound();
  return <LoreEntryView species={species} entry={entry} index={index} copy={copy.lore} />;
}
