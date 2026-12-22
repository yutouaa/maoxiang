import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Shanshui from "@/components/art/Shanshui";
import { loadFigure } from "@/components/art/figure";
import InputForm from "@/components/input/InputForm";
import { loadCopy } from "@/components/copy/load";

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

  const figure = await loadFigure(species);

  return (
    <div className="scene bleed">
      <div className="scene__sky">
        <Shanshui sun priority />
      </div>

      <div className="mx-auto w-full max-w-[46rem] px-4 pt-20 pb-16 sm:px-8 sm:pt-32 sm:pb-24">
        <div className="on-paper frame frame-corners reveal">
          {figure && (
            // eslint-disable-next-line @next/next/no-img-element -- 内联 SVG，装饰
            <img className="perch" src={figure} alt="" width={400} height={440} />
          )}
          <header className="form-head on-deep">
            <h1 className="page-title">{input.title}</h1>
            <p className="mx-auto mt-3 max-w-sm text-[0.9375rem] leading-7 text-balance! text-paper-dim">{input.intro}</p>
          </header>
          <div className="px-5 py-8 sm:px-12 sm:py-11">
            <InputForm species={species} copy={input} />
          </div>
        </div>

        {/* 三步说明放在表单下面：来这页的人是来填表的，想知道后面会发生什么再往下看 */}
        <ol className="on-deep mt-14 grid gap-8 bg-transparent! sm:grid-cols-3 sm:gap-6" aria-label="起盘三步">
          {input.steps.map((s) => (
            <li key={s.n} className="border-t border-(--color-line-strong) pt-5">
              <strong className="font-song flex items-baseline gap-3 text-lg font-semibold tracking-[0.08em] text-gold">
                <span aria-hidden="true">{s.n}</span>
                {s.title}
              </strong>
              <span className="mt-2 block text-sm leading-7 text-paper-dim">{s.body}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
