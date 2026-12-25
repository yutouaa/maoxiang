"use client";

// 合盘与座次：从本机和账号里挑起过盘的几位，推演在浏览器里先算一遍（即时出文字），
// 图的底板由服务端按同样的记录重算后出图，照片在浏览器里贴上去：默认按花色用本站备的照片，
// 传过照片的换成自己的那只（components/pet-cutout 在本机抠图，不上传）。
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { getRecord } from "@/components/api/client";
import { ApiError } from "@/components/api/errors";
import { listRemembered } from "@/components/api/local";
import { getSession, listMine } from "@/components/account/client";
import type { SpeciesCopy } from "@/components/copy/schema";
import { Button } from "@/components/ui/Button";
import Choice from "@/components/ui/Choice";
import Clauses from "@/components/ui/Clauses";
import InkLoader from "@/components/ui/InkLoader";
import Notice from "@/components/ui/Notice";
import { useFileShare, useWeChat } from "@/components/ui/share";
import { composePair, composeSeats, type CertificatePet } from "@/lib/card/compose";
import type { ReadingRecord } from "@/lib/contracts";
import { pairPets } from "@/lib/hepan/pair";
import { MAX_SEATS, MIN_SEATS, rankSeats } from "@/lib/hepan/seats";
import type { HepanData, HepanPet, PairResult, Seat } from "@/lib/hepan/types";
import { fill } from "@/lib/quiz/fill";
import PetSetting, { type CoatChoices, type Subject } from "./PetSetting";
import { readSocialSide } from "./social";

type Mode = "pair" | "seats";
type Answer = 0 | 1;

export interface HepanFlowProps {
  species: string;
  data: HepanData;
  /** 本站备的照片，按花色挑；物种没备时为 null，花卷里就空着 */
  pets: CoatChoices | null;
  photoCopy: SpeciesCopy["input"]["photo"];
  photoErrors: SpeciesCopy["input"]["photoErrors"];
  /** 起盘入口 */
  chartHref: string;
}

interface Candidate {
  id: string;
  name: string;
}

type Outcome = { mode: "pair"; names: [string, string]; result: PairResult } | { mode: "seats"; seats: Seat[]; rough: boolean };

/** 按下提交那一刻定下来的东西：文字结论、发给出图接口的内容、要贴的照片 */
interface Submitted {
  outcome: Outcome;
  request: CardRequest;
  subjects: (Subject | null)[];
}

/** 同一个名字起过几次盘的只留最新的一份 */
function dedupe(list: Candidate[]): Candidate[] {
  const seen = new Set<string>();
  return list.filter((c) => !seen.has(c.name) && seen.add(c.name));
}

export default function HepanFlow({ species, data, pets, photoCopy, photoErrors, chartHref }: HepanFlowProps) {
  const { copy } = data;
  const [mode, setMode] = useState<Mode>("pair");
  /** null：还在找 */
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [records, setRecords] = useState<Record<string, ReadingRecord | "missing" | "failed">>({});
  const [answers, setAnswers] = useState<Record<string, (Answer | undefined)[]>>({});
  const [submitted, setSubmitted] = useState<Submitted | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const subjects = useRef(new Map<string, Subject>());
  const fetching = useRef(new Set<string>());

  useEffect(() => {
    const ctl = new AbortController();
    const local = listRemembered(species);
    // 账号里的和本机记的并在一起；没登录、账号功能没开时只用本机的
    getSession(ctl.signal)
      .then((s) => (s.user ? listMine(ctl.signal) : []))
      .then((mine) => mine.filter((r) => r.species === species))
      .catch(() => [])
      .then((mine) => {
        if (ctl.signal.aborted) return;
        const byTime = [...local, ...mine].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
        const unique = byTime.filter((r, i) => byTime.findIndex((o) => o.id === r.id) === i);
        setCandidates(dedupe(unique.map(({ id, name }) => ({ id, name }))));
      });
    return () => ctl.abort();
  }, [species]);

  function load(id: string) {
    if (fetching.current.has(id)) return;
    fetching.current.add(id);
    void getRecord(species, id)
      .then((record) => setRecords((all) => ({ ...all, [id]: record })))
      .catch((err: unknown) => {
        setRecords((all) => ({ ...all, [id]: err instanceof ApiError && err.status === 404 ? "missing" : "failed" }));
      })
      .finally(() => fetching.current.delete(id));
  }

  function toggle(id: string) {
    setProblem(null);
    if (selected.includes(id)) return setSelected(selected.filter((s) => s !== id));
    // 两只合盘时再点第三只，顶掉最早挑的那只
    setSelected(mode === "pair" ? [...selected, id].slice(-2) : [...selected, id].slice(0, MAX_SEATS));
    if (!records[id] || records[id] === "failed") load(id);
  }

  function switchMode(next: Mode) {
    setMode(next);
    setProblem(null);
    if (next === "pair") setSelected((s) => s.slice(0, 2));
  }

  function submit() {
    const chosen: (HepanPet & { answers: Answer[] })[] = [];
    for (const id of selected) {
      const record = records[id];
      if (!record || typeof record === "string") return setProblem(record === "missing" ? copy.missing : record === "failed" ? copy.failed : copy.loading);
      const name = record.input.name;
      const mine = answers[id] ?? [];
      if (mode === "seats" && !data.seats.questions.every((_, i) => mine[i] !== undefined)) return setProblem(copy.unanswered);
      chosen.push({ id, name, chart: record.chart, socialSide: readSocialSide(species, name), answers: mine as Answer[] });
    }
    setProblem(null);
    const outcome: Outcome =
      mode === "pair"
        ? { mode, names: [chosen[0].name, chosen[1].name], result: pairPets(data, chosen[0], chosen[1]) }
        : { mode, seats: rankSeats(data, chosen), rough: chosen.some((p) => p.chart.pillars.day.confidence === "low") };
    // 座次图按名次摆，合盘图按挑的先后摆
    const order = outcome.mode === "pair" ? chosen : outcome.seats.map((s) => chosen.find((p) => p.id === s.id)!);
    setSubmitted({
      outcome,
      request: { mode, pets: order.map((p) => ({ id: p.id, socialSide: p.socialSide ?? null, ...(mode === "seats" ? { answers: p.answers } : {}) })) },
      subjects: order.map((p) => subjects.current.get(p.id) ?? null),
    });
  }

  if (submitted) return <Result species={species} data={data} {...submitted} onAgain={() => setSubmitted(null)} />;

  if (candidates === null) return <InkLoader label={copy.loading} className="mt-10" />;
  if (candidates.length < 2) {
    return (
      <div className="mx-auto mt-8 max-w-md text-center">
        <Notice tone="info">{copy.needMore}</Notice>
        <Link href={chartHref} className="btn btn-primary mt-5">
          {copy.addPet}
        </Link>
      </div>
    );
  }

  const [min, max] = mode === "pair" ? [2, 2] : [MIN_SEATS, MAX_SEATS];
  const ready = selected.length >= min && selected.every((id) => typeof records[id] === "object");

  return (
    <div className="mt-6">
      <div className="choices choices--free justify-center!" role="group" aria-label={copy.title}>
        {(["pair", "seats"] as const).map((m) => (
          <Choice key={m} pressed={mode === m} onClick={() => switchMode(m)}>
            {m === "pair" ? copy.pairTab : copy.seatsTab}
          </Choice>
        ))}
      </div>

      <div className="mt-7" role="group" aria-labelledby="hepan-pick">
        <p id="hepan-pick" className="field-label">
          {mode === "pair" ? copy.pairPick : copy.seatsPick}
        </p>
        <div className="choices choices--free mt-1">
          {candidates.map((c) => {
            const on = selected.includes(c.id);
            return (
              <Choice key={c.id} pressed={on} onClick={() => toggle(c.id)}>
                <span className="max-w-[12em] truncate">{c.name}</span>
              </Choice>
            );
          })}
          <Link href={chartHref} className="btn btn-ghost">
            {copy.addPet}
          </Link>
        </div>
        {mode === "seats" && selected.length >= max && <p className="mt-2 text-note text-paper-dim">{copy.seatsPick}</p>}
      </div>

      <div className="mt-6 grid gap-6 empty:hidden md:grid-cols-2">
      {selected.map((id, index) => {
        const record = records[id];
        const name = candidates.find((c) => c.id === id)?.name ?? "";
        if (record === undefined) return <InkLoader key={id} label={copy.loading} />;
        if (typeof record === "string") {
          return (
            <Notice key={id} tone="error">
              <p>
                {fill(copy.petSection, { name })}：{record === "missing" ? copy.missing : copy.failed}
              </p>
              {record === "failed" && (
                <Button variant="secondary" className="mt-3" onClick={() => load(id)}>
                  {copy.retry}
                </Button>
              )}
            </Notice>
          );
        }
        return (
          <PetSetting
            key={id}
            species={species}
            data={data}
            record={record}
            index={index}
            pets={pets}
            photoCopy={photoCopy}
            photoErrors={photoErrors}
            answers={mode === "seats" ? (answers[id] ?? []) : null}
            onAnswer={(question, value) => {
              setProblem(null);
              setAnswers((all) => {
                const next = [...(all[id] ?? [])];
                next[question] = value;
                return { ...all, [id]: next };
              });
            }}
            onSubject={(subject) => {
              if (subject) subjects.current.set(id, subject);
              else subjects.current.delete(id);
            }}
          />
        );
      })}
      </div>

      {problem && (
        <Notice tone="error" className="mt-6">
          {problem}
        </Notice>
      )}
      <Button className="mt-7 w-full" onClick={submit} disabled={!ready} sheen={ready}>
        {mode === "pair" ? copy.submitPair : copy.submitSeats}
      </Button>
      <p className="mt-4 text-center text-note text-balance! text-paper-dim">{copy.photoHint}</p>
    </div>
  );
}

interface CardRequest {
  mode: Mode;
  pets: { id: string; socialSide: 0 | 1 | null; answers?: Answer[] }[];
}

interface Card {
  url: string;
  blob: Blob;
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

/** 底图上贴照片。照片缺一张或画布不可用时，退回没有照片的底图。 */
async function composeCard(mode: Mode, template: HTMLImageElement, subjects: readonly (Subject | null)[]): Promise<Blob | null> {
  if (subjects.some((s) => s === null)) return null;
  try {
    const pets: CertificatePet[] = await Promise.all((subjects as Subject[]).map(async (s) => ({ source: await loadImage(s.src), kind: s.kind })));
    return mode === "pair" ? await composePair(template, [pets[0], pets[1]]) : await composeSeats(template, pets);
  } catch {
    return null;
  }
}

function Result({ species, data, outcome, request, subjects, onAgain }: { species: string; data: HepanData; outcome: Outcome; request: CardRequest; subjects: (Subject | null)[]; onAgain: () => void }) {
  const { copy } = data;
  const [card, setCard] = useState<Card | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const wechat = useWeChat();
  const shareable = useFileShare();
  const body = JSON.stringify(request);
  // 进了结果页照片就定下来了；父组件重渲染不必重出一张
  const chosen = useRef(subjects);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    const ctl = new AbortController();
    let url: string | null = null;
    let frame: string | null = null;
    (async () => {
      const res = await fetch(`/api/${species}/hepan/card`, { method: "POST", headers: { "Content-Type": "application/json" }, body, signal: ctl.signal });
      if (!res.ok) {
        const info = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        throw new Error(info?.error?.message ?? copy.failed);
      }
      const blob = await res.blob();
      frame = URL.createObjectURL(blob);
      const template = await loadImage(frame);
      const composed = (await composeCard((JSON.parse(body) as CardRequest).mode, template, chosen.current)) ?? blob;
      if (ctl.signal.aborted) return;
      url = URL.createObjectURL(composed);
      setCard({ url, blob: composed });
    })()
      .catch((err: unknown) => {
        if (ctl.signal.aborted) return;
        // 网络错误等的英文信息不直接给用户看
        setFailure(err instanceof Error && /[一-鿿]/.test(err.message) ? err.message : copy.failed);
      })
      .finally(() => frame && URL.revokeObjectURL(frame));
    return () => {
      ctl.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [species, body, attempt, copy.failed]);

  const title = outcome.mode === "pair" ? outcome.result.title : copy.seatsTitle;
  const alt =
    outcome.mode === "pair"
      ? fill(copy.pairAlt, { first: outcome.names[0], second: outcome.names[1], title: outcome.result.title })
      : fill(copy.seatsAlt, { list: outcome.seats.map((s) => `${s.name}${s.title}`).join("，") });
  const fileName = `maoxiang-hepan-${outcome.mode}.png`;
  const note = outcome.mode === "pair" ? copy.pairNote : copy.seatsNote;
  const rough = outcome.mode === "pair" ? outcome.result.rough : outcome.rough;

  async function share() {
    if (!card) return;
    try {
      await navigator.share({ files: [new File([card.blob], fileName, { type: "image/png" })], title });
    } catch {
      // 用户取消或环境不支持：「保存」仍然可用
    }
  }

  return (
    <section className="cert-page mt-6" data-testid="hepan-result">
      <div className="cert-page__head text-center">
        {outcome.mode === "pair" && (
          <p className="text-paper-dim">
            {outcome.names[0]} {copy.and} {outcome.names[1]}
          </p>
        )}
        <h2 ref={heading} tabIndex={-1} className="font-song mt-1 text-section font-black text-paper outline-none">
          {title}
        </h2>
        {outcome.mode === "pair" ? (
          <>
            <p className="mt-2 text-paper-dim">
              <Clauses text={outcome.result.comment} />
            </p>
            <dl className="mt-4 space-y-1">
              <div className="flex justify-center gap-3">
                <dt className="text-paper-dim">{copy.yieldLabel}</dt>
                <dd className="font-bold text-paper">{outcome.result.yielding.text}</dd>
              </div>
              {outcome.result.social && (
                <div className="flex justify-center gap-3">
                  <dt className="text-paper-dim">{copy.socialLabel}</dt>
                  <dd className="font-bold text-paper">{outcome.result.social}</dd>
                </div>
              )}
            </dl>
          </>
        ) : (
          <ol className="mt-3 space-y-1">
            {outcome.seats.map((s) => (
              <li key={s.id} className="flex justify-center gap-3">
                <span className="text-paper-dim">{s.title}</span>
                <span className="font-bold text-paper">{s.name}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="mt-3 text-note text-paper-dim">{note}</p>
        {rough && <p className="mt-1 text-note text-paper-dim">{copy.rough}</p>}
      </div>

      <div className="cert-page__card">
        {failure ? (
          <Notice tone="error">
            <p>{failure}</p>
            <Button
              variant="secondary"
              className="mt-3"
              onClick={() => {
                setFailure(null);
                setAttempt((n) => n + 1);
              }}
            >
              {copy.retry}
            </Button>
          </Notice>
        ) : card ? (
          // eslint-disable-next-line @next/next/no-img-element -- blob 地址，不走图片优化
          <img src={card.url} alt={alt} width={1080} height={1440} className="card-drop h-auto w-full shadow-sheet" data-testid="hepan-card" />
        ) : (
          <div className="flex aspect-[3/4] w-full items-center justify-center rounded-(--radius-control) bg-ink-3">
            <InkLoader label={copy.generating} />
          </div>
        )}
      </div>

      <div className="cert-page__foot">
      {card && (
        <div className="flex gap-3">
          <a href={card.url} download={fileName} className="btn btn-primary flex-1">
            {copy.save}
          </a>
          {shareable && (
            <button type="button" className="btn btn-secondary" onClick={share}>
              {copy.share}
            </button>
          )}
        </div>
      )}
      {card && wechat && <p className="mt-3 text-center text-note text-paper-dim">在微信里请长按图片保存。</p>}
      <div className="mt-7 text-center">
        <Button variant="ghost" onClick={onAgain}>
          {copy.again}
        </Button>
      </div>
      </div>
    </section>
  );
}
