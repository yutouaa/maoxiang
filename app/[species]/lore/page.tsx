import type { Metadata } from "next";
import { notFound } from "next/navigation";
import LoreList from "@/components/lore/LoreList";
import { loadDisplayLore } from "@/components/lore/load";
import { fill } from "@/components/copy/fill";
import { loadCopy } from "@/components/copy/load";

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
      <header className="reveal pt-6">
        <h1 className="font-kai text-4xl tracking-[0.15em] text-paper">{copy.lore.title}</h1>
        <p className="mt-4 leading-8 text-paper-dim">{copy.lore.intro}</p>
        <p className="mt-2 text-sm text-paper-dim" data-testid="lore-count">
          {fill(copy.lore.count, { count: index.entries.length })}
        </p>
      </header>
      <div className="mt-10">
        <LoreList species={species} index={index} copy={copy.lore} />
      </div>
    </>
  );
}
