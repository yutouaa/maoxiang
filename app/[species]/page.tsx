import type { Metadata } from "next";
import { notFound } from "next/navigation";
import InputForm from "@/components/input/InputForm";
import { loadCopy } from "@/components/copy/load";
import Divider from "@/components/ui/Divider";

type Props = { params: Promise<{ species: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { species } = await params;
  const copy = loadCopy(species);
  return copy ? { title: copy.input.title, description: copy.input.intro } : {};
}

/** 输入页：猫名、性别、三种生日模式、照片 */
export default async function InputPage({ params }: Props) {
  const { species } = await params;
  const copy = loadCopy(species);
  if (!copy) notFound();
  const { input } = copy;

  return (
    <>
      <header className="reveal pt-6">
        <h1 className="font-kai text-4xl tracking-[0.15em] text-paper">{input.title}</h1>
        <p className="mt-4 leading-8 text-paper-dim">{input.intro}</p>
      </header>

      <ol className="mt-8 space-y-4" aria-label="起盘三步">
        {input.steps.map((s) => (
          <li key={s.n} className="flex items-start gap-4">
            <span aria-hidden="true" className="font-kai text-2xl text-cinnabar-text">
              {s.n}
            </span>
            <div className="min-w-0 text-[0.95rem] leading-7">
              <strong className="font-kai block text-lg font-normal tracking-[0.1em] text-gold">{s.title}</strong>
              <span className="text-paper-dim">{s.body}</span>
            </div>
          </li>
        ))}
      </ol>

      <Divider glyph="◆" className="my-8" />

      <InputForm species={species} copy={input} />
    </>
  );
}
