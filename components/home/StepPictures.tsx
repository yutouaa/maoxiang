import { SAMPLE_PILLARS } from "../site";

/** 三步各配一张小画，都是装饰（aria-hidden）：文字已经把这一步说全了 */

/** 立柱：三块干支牌 */
export function PillarsPicture() {
  return (
    <div aria-hidden="true" className="step-picture on-deep flex items-center justify-center gap-5">
      {SAMPLE_PILLARS.map((p, i) => (
        <span key={p} className="plaque m-0! w-16! py-4! text-[2rem]!" data-self={i === 2 || undefined}>
          <span>{p[0]}</span>
          <span>{p[1]}</span>
        </span>
      ))}
    </div>
  );
}

/** 观相：月洞窗里坐着的背影 */
export function FigurePicture({ figure }: { figure: string | null }) {
  return (
    <div aria-hidden="true" className="step-picture flex items-end justify-center bg-ink-3">
      <span className="moon-gate">
        {figure && (
          // eslint-disable-next-line @next/next/no-img-element -- 内联 SVG
          <img src={figure} alt="" width={400} height={440} className="moon-gate__figure" />
        )}
      </span>
    </div>
  );
}

/** 引古籍：朱丝栏里的两三句原文 */
export function QuotePicture({ quotes }: { quotes: string[] }) {
  return (
    <div aria-hidden="true" className="step-picture flex items-center justify-center bg-ink-2">
      <ul className="ruled text-lg">
        {quotes.map((q) => (
          <li key={q}>{q}</li>
        ))}
      </ul>
    </div>
  );
}
