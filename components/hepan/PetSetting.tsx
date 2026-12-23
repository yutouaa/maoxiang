"use client";

// 挑中的一位：放哪张照片（花色或自家照片），座次模式下再答三道题。
import { useEffect, useRef, useState } from "react";
import { useOwnPet } from "@/components/art/own-pet";
import type { SpeciesCopy } from "@/components/copy/schema";
import PhotoPicker from "@/components/input/PhotoPicker";
import type { PreparedPhoto } from "@/components/photo/prepare";
import Chip from "@/components/ui/Chip";
import InkLoader from "@/components/ui/InkLoader";
import { matchCoat } from "@/lib/card/coat";
import type { ReadingRecord } from "@/lib/contracts";
import type { HepanData } from "@/lib/hepan/types";
import { fill } from "@/lib/quiz/fill";

/** 本站备的照片，以及按照片识别结果挑花色的办法 */
export interface CoatChoices {
  default: string;
  coats: { group: string; label: string; photo: { src: string; width: number; height: number } }[];
  /** 识别结果里哪一项是毛色，每个花色认哪些字 */
  feature: string;
  match: { key: string; match: string[] }[];
}

/** 图上要贴的那张 */
export interface Subject {
  src: string;
  kind: "cutout" | "photo";
}

/** 默认花色：照片识别认出过毛色就照它；没有时按挑中的先后轮着给，免得几位长得一样 */
function defaultCoat(pets: CoatChoices, record: ReadingRecord, index: number): string {
  const values = (record.features?.features ?? []).filter((f) => f.feature === pets.feature).map((f) => f.value);
  const known = matchCoat(pets.match, values)?.key;
  if (known && pets.coats.some((c) => c.group === known)) return known;
  const start = Math.max(0, pets.coats.findIndex((c) => c.group === pets.default));
  return pets.coats[(start + index) % pets.coats.length].group;
}

export default function PetSetting({
  species,
  data,
  record,
  index,
  pets,
  photoCopy,
  photoErrors,
  answers,
  onAnswer,
  onSubject,
}: {
  species: string;
  data: HepanData;
  record: ReadingRecord;
  index: number;
  pets: CoatChoices | null;
  photoCopy: SpeciesCopy["input"]["photo"];
  photoErrors: SpeciesCopy["input"]["photoErrors"];
  /** null：两只合盘，不问座次题 */
  answers: (0 | 1 | undefined)[] | null;
  onAnswer: (question: number, value: 0 | 1) => void;
  onSubject: (subject: Subject | null) => void;
}) {
  const { copy } = data;
  const name = record.input.name;
  const [picked, setPicked] = useState<string | null>(null);
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [upload, setUpload] = useState<Subject | null>(null);
  const [cutting, setCutting] = useState(false);
  const [cutFailed, setCutFailed] = useState(false);
  const picks = useRef(0);
  // 本机存着的那张只在名字对得上时用
  const own = useOwnPet(species, name);

  const coat = picked ?? (pets ? defaultCoat(pets, record, index) : "");
  const coatPhoto = pets?.coats.find((c) => c.group === coat)?.photo;
  const src = upload?.src ?? own?.url ?? coatPhoto?.src ?? null;
  const kind = upload?.kind ?? own?.kind ?? "cutout";

  useEffect(() => {
    onSubject(src ? { src, kind } : null);
  });

  // 预览地址与抠好的图不再用时释放
  useEffect(() => () => photo?.release(), [photo]);
  useEffect(() => () => void (upload && URL.revokeObjectURL(upload.src)), [upload]);

  async function pick(next: PreparedPhoto | null) {
    const mine = ++picks.current;
    setPhoto(next);
    setUpload(null);
    setCutFailed(false);
    setCutting(next !== null);
    if (!next) return;
    // 抠图模型按需加载；这里只抠给这张图用，不写进本机存储
    const made = await import("../pet-cutout/make").then((m) => m.buildCutout(next.blob)).catch(() => null);
    if (mine !== picks.current) return;
    setCutting(false);
    if (made) setUpload({ src: URL.createObjectURL(made.blob), kind: made.kind });
    else setCutFailed(true);
  }

  return (
    <fieldset className="frame mt-6 px-5 py-6" data-testid="hepan-pet">
      <legend className="font-song px-2 text-lg font-bold tracking-[0.08em] text-paper">{fill(copy.petSection, { name })}</legend>
      <div className="flex flex-col items-center gap-3">
        {src && (
          // eslint-disable-next-line @next/next/no-img-element -- 本机或本站的小图，不走图片优化
          <img src={src} alt="" width={96} height={96} className="size-24 shrink-0 rounded-full border-2 border-gilt bg-ink-3 object-cover object-top" />
        )}
        {!upload && own && <p className="text-sm leading-7 text-paper-dim">{copy.storedPhoto}</p>}
        {!upload && !own && pets && pets.coats.length > 1 && (
          <div className="flex flex-wrap justify-center gap-2" role="group" aria-label={fill(copy.coatLabel, { name })}>
            {pets.coats.map((c) => (
              <Chip key={c.group} tone={c.group === coat ? "cinnabar" : "plain"} pressed={c.group === coat} onClick={() => setPicked(c.group)}>
                {c.group === coat && <span aria-hidden="true">✓</span>}
                {c.label}
              </Chip>
            ))}
          </div>
        )}
      </div>
      <div className="mt-4">
        <PhotoPicker value={photo} onChange={pick} copy={{ ...photoCopy, label: fill(copy.photoLabel, { name }), hint: "" }} errors={photoErrors} />
      </div>
      {cutting && <InkLoader label={copy.cutting} className="mt-3" />}
      {cutFailed && <p className="mt-2 text-sm text-paper-dim">{photoErrors.decode_failed}</p>}
      {answers &&
        data.seats.questions.map((q, i) => (
          <div key={q.text} className="mt-5" role="group" aria-label={`${name}：${q.text}`}>
            <p className="field-label">{q.text}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {q.options.map((option, value) => (
                <Chip key={option} tone={answers[i] === value ? "cinnabar" : "plain"} pressed={answers[i] === value} onClick={() => onAnswer(i, value as 0 | 1)}>
                  {answers[i] === value && <span aria-hidden="true">✓</span>}
                  {option}
                </Chip>
              ))}
            </div>
          </div>
        ))}
    </fieldset>
  );
}
