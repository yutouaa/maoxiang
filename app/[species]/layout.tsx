import { notFound } from "next/navigation";
import PageShell from "@/components/ui/PageShell";
import { listCopySpecies, loadCopy } from "@/components/copy/load";

/** 只有登记过文案的物种才有页面；其余路径一律 404 */
export const dynamicParams = false;

export function generateStaticParams() {
  return listCopySpecies().map((species) => ({ species }));
}

export default async function SpeciesLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ species: string }>;
}) {
  const { species } = await params;
  const copy = loadCopy(species);
  if (!copy) notFound();
  return (
    <PageShell species={species} speciesLabel={copy.name}>
      {children}
    </PageShell>
  );
}
