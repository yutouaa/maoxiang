import type { Metadata } from "next";
import { notFound } from "next/navigation";
import LoreList from "@/components/lore/LoreList";
import { loadDisplayLore } from "@/components/lore/load";
import { fill } from "@/components/copy/fill";
import { loadCopy } from "@/components/copy/load";
import Clauses from "@/components/ui/Clauses";
import PageHead from "@/components/ui/PageHead";

type Props = { params: Promise<{ species: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { species } = await params;
  const copy = loadCopy(species);
  return copy ? { title: copy.lore.title, description: copy.lore.intro } : {};
}

/** 古籍条文总表：静态生成，只含可展示的条目 */
export default async function LorePage({ params }: Props) {
  const { species } = await params;
  const copy = loadCopy(species);
  const index = loadDisplayLore(species);
  if (!copy || !index) notFound();
  return (
    <>
      <PageHead title={copy.lore.title}>
        <p className="measure mt-4 text-paper-dim">
          <Clauses text={copy.lore.intro} />
        </p>
        <p className="font-song mt-2 font-semibold text-gold" data-testid="lore-count">
          {fill(copy.lore.count, { count: index.entries.length })}
        </p>
      </PageHead>
      <LoreList species={species} index={index} copy={copy.lore} />
    </>
  );
}
