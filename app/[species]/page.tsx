import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { preload } from "react-dom";
import PetPortrait from "@/components/art/PetPortrait";
import ScrollArt from "@/components/art/ScrollArt";
import InputForm from "@/components/input/InputForm";
import Clauses from "@/components/ui/Clauses";
import { loadCopy } from "@/components/copy/load";
import { loadPortraits, toPicture } from "@/lib/portraits";

type Props = { params: Promise<{ species: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { species } = await params;
  const copy = loadCopy(species);
  return copy ? { title: copy.input.title, description: copy.input.description } : {};
}

/** 输入页：猫名、性别、三种生日模式、照片 */
export default async function InputPage({ params }: Props) {
  const { species } = await params;
  const copy = loadCopy(species);
  if (!copy) notFound();
  const { input } = copy;
  const portraits = loadPortraits(species);
  // 整屏的底是 CSS 背景里的红绫，样式表下完才会去取它：在 head 里（以及 Link 响应头）提前预载
  preload("/art/damask.webp", { as: "image", fetchPriority: "high" });

  return (
    <div className="scene damask bleed">
      <div className="scene__sky">
        <ScrollArt priority />
        <div aria-hidden="true" className="fret" />
      </div>

      <div className="mx-auto w-full max-w-[46rem] px-4 pt-36 pb-16 sm:px-8 sm:pt-52 sm:pb-24">
        <div className="reveal relative isolate">
          <PetPortrait species={species} portrait={portraits && toPicture(portraits.scene)} className="pet--perch" />
          <div className="on-paper frame">
            <header className="form-head">
              <h1 className="page-title">{input.title}</h1>
              <p className="mx-auto mt-3 max-w-md text-balance! text-paper-dim">
                <Clauses text={input.intro} />
              </p>
            </header>
            <div className="px-5 pt-4 pb-7 sm:px-12 sm:pt-7 sm:pb-12">
              <InputForm species={species} copy={input} petCopy={copy.pet} />
            </div>
          </div>
        </div>

        {/* 三步说明放在表单下面：来这页的人是来填表的，想知道后面会发生什么再往下看 */}
        <ol className="on-deep mt-14 grid gap-8 bg-transparent! sm:grid-cols-3 sm:gap-6" aria-label="起盘三步">
          {input.steps.map((s) => (
            <li key={s.n} className="rule-t pt-5">
              <strong className="font-song flex items-baseline gap-2.5 text-item font-normal text-gold">
                <span aria-hidden="true">{s.n}</span>
                {s.title}
              </strong>
              <span className="mt-1.5 block text-note text-paper-dim">
                <Clauses text={s.body} />
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
