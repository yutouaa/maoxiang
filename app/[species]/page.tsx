import type { Metadata } from "next";
import type { CSSProperties } from "react";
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

      {/* 三步说明收成一行：手机上只留序号与标题，宽一点的屏再带上一句话；表单不被它推到屏幕下面 */}
      <ol className="reveal mt-6 grid grid-cols-3 gap-3" aria-label="起盘三步" style={{ "--i": 1 } as CSSProperties}>
        {input.steps.map((s) => (
          <li key={s.n} className="border-t border-(--color-line-strong) pt-3">
            <span aria-hidden="true" className="font-kai block text-xl leading-none text-cinnabar-text">
              {s.n}
            </span>
            <strong className="font-kai mt-1.5 block text-base font-normal tracking-[0.08em] text-gold">{s.title}</strong>
            <span className="mt-1 hidden text-sm leading-6 text-paper-dim sm:block">{s.body}</span>
          </li>
        ))}
      </ol>

      <Divider glyph="◆" className="my-7" />

      <InputForm species={species} copy={input} />
    </>
  );
}
