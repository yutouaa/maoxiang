import type { Metadata, ResolvingMetadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { loadCopy } from "@/components/copy/load";
import HepanFlow from "@/components/hepan/HepanFlow";
import Clauses from "@/components/ui/Clauses";
import PageHead from "@/components/ui/PageHead";
import { buildBrandShareMetadata } from "@/lib/card/brand-meta";
import { resolveOrigin } from "@/lib/card/origin";
import { loadTheme } from "@/lib/card/theme";
import { loadHepan } from "@/lib/hepan/load";
import { loadPortraits } from "@/lib/portraits";

type Props = { params: Promise<{ species: string }> };

/** 合盘图上的二维码指向这一页，所以带上分享预览图 */
export async function generateMetadata({ params }: Props, parent: ResolvingMetadata): Promise<Metadata> {
  const data = loadHepan((await params).species);
  if (!data) return {};
  const { openGraph } = await parent;
  const { title, intro: description } = data.copy;
  return {
    ...buildBrandShareMetadata({ origin: resolveOrigin(await headers()), title, description, siteName: openGraph?.siteName, locale: openGraph?.locale }),
    title,
    description,
  };
}

/** 合盘与座次页。物种没有 hepan.json 就没有这个页面。 */
export default async function HepanPage({ params }: Props) {
  const { species } = await params;
  const copy = loadCopy(species);
  const data = loadHepan(species);
  if (!copy || !data) notFound();

  const certificate = loadPortraits(species)?.certificate;
  const { theme } = await loadTheme(species);
  const pets = certificate
    ? {
        default: certificate.default,
        coats: certificate.coats.map((c) => ({ group: c.group, label: c.label, photo: { src: c.photo.src, width: c.photo.width, height: c.photo.height } })),
        feature: theme.coatFeature,
        match: Object.entries(theme.silhouette.groups).map(([key, { match }]) => ({ key, match })),
      }
    : null;

  return (
    <>
      <PageHead title={data.copy.title}>
        <p className="measure mt-4 text-paper-dim">
          <Clauses text={data.copy.intro} />
        </p>
      </PageHead>
      <HepanFlow species={species} data={data} pets={pets} photoCopy={copy.input.photo} photoErrors={copy.input.photoErrors} chartHref={`/${species}`} />
    </>
  );
}
