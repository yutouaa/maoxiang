import PetPortrait, { type PetPortraitProps } from "../art/PetPortrait";
import { SAMPLE_PILLARS } from "../site";

/** 三步各配一张小画，都是装饰（aria-hidden）：文字已经把这一步说全了 */

/** 立柱：三块干支牌 */
export function PillarsPicture() {
  return (
    <div aria-hidden="true" className="step-picture on-deep damask flex items-center justify-center gap-3 lg:gap-5">
      {SAMPLE_PILLARS.map((p, i) => (
        <span key={p} className="plaque m-0! w-14! py-4! lg:w-16!" data-self={i === 2 || undefined}>
          <span>{p[0]}</span>
          <span>{p[1]}</span>
        </span>
      ))}
    </div>
  );
}

/** 观相：花丛前的圆窗，里面是正脸 */
export function FigurePicture(pet: Pick<PetPortraitProps, "portrait" | "species">) {
  return (
    <div aria-hidden="true" className="step-picture flex items-end justify-center bg-ink-3">
      <span className="moon-gate">
        <PetPortrait {...pet} round lazy className="pet--window" />
      </span>
    </div>
  );
}

/** 引古籍：朱丝栏里的两三句原文 */
export function QuotePicture({ quotes }: { quotes: string[] }) {
  return (
    <div aria-hidden="true" className="step-picture flex items-center justify-center bg-ink-2">
      <ul className="ruled text-body">
        {quotes.map((q) => (
          <li key={q}>{q}</li>
        ))}
      </ul>
    </div>
  );
}
