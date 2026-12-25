"use client";

// 趣味人格测试：起名 → 一题一屏 → 结果与认定书。计分在浏览器里先算一遍（即时出结果），
// 认定书的底图由服务端按答案重算后出图，猫在浏览器里贴上去：默认是所选花色的照片，
// 用户传了照片就换成他自己的猫（components/pet-cutout 在本机抠图，不上传）。
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import LoginDialog from "@/components/account/LoginDialog";
import type { SpeciesCopy } from "@/components/copy/schema";
import PhotoPicker from "@/components/input/PhotoPicker";
import { restorePet, swapPet, useOwnPet, useSwapping } from "@/components/art/own-pet";
import type { PreparedPhoto } from "@/components/photo/prepare";
import { Button } from "@/components/ui/Button";
import Choice from "@/components/ui/Choice";
import InkLoader from "@/components/ui/InkLoader";
import { useFileShare, useWeChat } from "@/components/ui/share";
import { saveSocialSide } from "@/components/hepan/social";
import Notice from "@/components/ui/Notice";
import type { Turn } from "@/components/ui/page-turn";
import { PawProgress } from "./Decor";
import "./quiz.css";
import { AUTH_PATHS, type SessionResponse } from "@/lib/auth/api-paths";
import { composeCertificate } from "@/lib/card/compose";
import { NAME_MAX_CHARS } from "@/lib/card/text";
import { fill } from "@/lib/quiz/fill";
import { scoreQuiz } from "@/lib/quiz/score";
import type { Quiz, QuizAnswer } from "@/lib/quiz/types";

export interface QuizFlowProps {
  quiz: Quiz;
  photoCopy: SpeciesCopy["input"]["photo"];
  photoErrors: SpeciesCopy["input"]["photoErrors"];
  requireLogin: boolean;
  /** 生日命盘入口 */
  chartHref: string;
  /** 起始页的两张圆头像，顺序与题库里的标签一致；没有就不放 */
  faces: [Picture, Picture] | null;
  /** 认定书上默认的猫，按花色挑；物种没备照片时为 null，花卷里就空着 */
  pets: { default: string; coats: { group: string; label: string; photo: Picture }[] } | null;
}

interface Picture {
  src: string;
  width: number;
  height: number;
}

/** 绛红题签里的标签颜色：第一项浅朱，第二项金 */
const SIDE_TEXT = ["text-cinnabar-text", "text-gold"] as const;

export default function QuizFlow({ quiz, photoCopy, photoErrors, requireLogin, chartHref, faces, pets }: QuizFlowProps) {
  const { copy, questions } = quiz;
  const [name, setName] = useState("");
  /** -1 是起始页，questions.length 是结果页 */
  const [step, setStep] = useState(-1);
  /** 往哪边翻：下一题从右边来，上一题从左边来 */
  const [turn, setTurn] = useState<Turn>("next");
  const [answers, setAnswers] = useState<QuizAnswer[]>([]);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // 换题、出结果时把焦点带到新标题上：读屏会念出新的一题，键盘用户不用从头 Tab
  useEffect(() => {
    if (!moved.current) return;
    headingRef.current?.focus();
  }, [step]);

  function go(next: number) {
    moved.current = true;
    setTurn(next < step ? "back" : "next");
    setStep(next);
  }

  function choose(value: QuizAnswer) {
    const next = answers.slice();
    next[step] = value;
    setAnswers(next);
    go(step + 1);
  }

  if (step < 0) {
    const tags = quiz.axes.find((a) => a.tags)?.tags;
    return (
      <div className="quiz">
        <Banner brand={copy.certificateBrand}>
          <h1 className="quiz-heading mt-3 text-section">{copy.title}</h1>
        </Banner>
        <div className="pt-8">
          {faces && tags && (
            <div className="reveal flex justify-center gap-8">
              {/* 顺序按标题念法：后一项在左 */}
              {([1, 0] as const).map((side) => (
                <figure key={side} className="w-28 text-center sm:w-32">
                  {/* eslint-disable-next-line @next/next/no-img-element -- 已裁好的小图，不走图片优化 */}
                  <img src={faces[side].src} alt="" width={faces[side].width} height={faces[side].height} className="quiz-face h-auto w-full" />
                  <figcaption className="quiz-figcaption mt-4 text-item font-black">{tags[side]}</figcaption>
                </figure>
              ))}
            </div>
          )}
          <p className="mx-auto mt-6 max-w-sm text-center text-balance! text-paper-dim">{copy.intro}</p>
          <form
            className="frame mx-auto mt-6 max-w-sm space-y-6 px-6 pt-4 pb-7"
            onSubmit={(e) => {
              e.preventDefault();
              go(0);
            }}
          >
            <div className="slip-row [--slip-label-wide:5.25rem] [--slip-label:5rem]">
              <label className="field-label" htmlFor="quiz-name">
                {copy.nameLabel}
              </label>
              <input
                id="quiz-name"
                name="petName"
                className="field-input"
                value={name}
                maxLength={NAME_MAX_CHARS}
                placeholder={copy.namePlaceholder}
                autoComplete="off"
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full" sheen>
              {copy.start}
            </Button>
            <p className="text-center text-note text-balance! text-paper-dim">{copy.note}</p>
          </form>
        </div>
      </div>
    );
  }

  const title = <h1 className="section-mark section-mark--center">{copy.title}</h1>;

  if (step < questions.length) {
    const q = questions[step];
    const progress = fill(copy.progress, { n: step + 1, total: questions.length });
    return (
      <div className="quiz">
        <Banner>
          {title}
          <div className="mt-4">
            <PawProgress total={questions.length} current={step} />
          </div>
          <p className="mt-2 text-note tabular-nums">{progress}</p>
        </Banner>
        <section className="mx-auto max-w-md pt-6" data-testid="quiz-question">
          <div key={step} className="quiz-page" data-turn={turn}>
            <h2 ref={headingRef} tabIndex={-1} className="flex min-h-24 items-center justify-center text-center text-card font-black outline-none">
              <span className="sr-only">{progress}。</span>
              {q.text}
            </h2>
            <div className="mt-4 grid gap-3">
              {q.options.map((label, i) => (
                <button
                  key={i}
                  type="button"
                  className="quiz-choice"
                  style={{ "--i": i + 1 } as CSSProperties}
                  data-testid="quiz-option"
                  aria-pressed={answers[step] === i}
                  onClick={() => choose(i as QuizAnswer)}
                >
                  <span className="choice">{label}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="mt-5 flex justify-center">
            <Button variant="ghost" onClick={() => go(step - 1)}>
              {copy.previous}
            </Button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <Result
      title={title}
      quiz={quiz}
      answers={answers}
      name={name.trim()}
      headingRef={headingRef}
      photoCopy={photoCopy}
      photoErrors={photoErrors}
      requireLogin={requireLogin}
      chartHref={chartHref}
      pets={pets}
      onRetake={() => {
        setAnswers([]);
        go(-1);
      }}
    />
  );
}

/** 页首的绛红题签，下沿一条织锦 */
function Banner({ brand, children }: { brand?: string; children: ReactNode }) {
  return (
    <>
      <header className="quiz-banner bleed-pad on-deep damask">
        {brand && <p className="section-mark section-mark--center">{brand}</p>}
        {children}
      </header>
      <div aria-hidden="true" className="fret bleed" />
    </>
  );
}

interface Certificate {
  img: HTMLImageElement;
  blob: Blob;
  url: string;
}

/** 认定书上当前放的那只：用户自己的猫，或所选花色的照片 */
interface Subject {
  src: string;
  kind: "cutout" | "photo";
  own: boolean;
}

interface Composed {
  url: string;
  blob: Blob;
  subject: Subject;
}

function Result({
  quiz,
  answers,
  name,
  headingRef,
  photoCopy,
  photoErrors,
  requireLogin,
  chartHref,
  pets,
  onRetake,
  title,
}: Omit<QuizFlowProps, "faces"> & { title: ReactNode; answers: QuizAnswer[]; name: string; headingRef: React.RefObject<HTMLHeadingElement | null>; onRetake: () => void }) {
  const { copy, species } = quiz;
  const result = scoreQuiz(quiz, answers);
  const shownName = name || copy.fallbackName;
  const headline = fill(copy.resultHeadline, { name: shownName, tag: result.tag ?? result.title });

  /** null：还在查登录状态；false：需要登录 */
  const [allowed, setAllowed] = useState<boolean | null>(requireLogin ? null : true);
  const [loginOpen, setLoginOpen] = useState(false);
  const [cert, setCert] = useState<Certificate | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [cutFailed, setCutFailed] = useState(false);
  const picks = useRef(0);
  const [coat, setCoat] = useState(pets?.default ?? "");
  const [composed, setComposed] = useState<Composed | null>(null);
  const [composeFailed, setComposeFailed] = useState<string | null>(null);
  const wechat = useWeChat();
  const shareable = useFileShare();

  // 起了名字的记一下社交这一项，合盘时「相处」一句用得上（只在本机）
  useEffect(() => {
    if (name && result.tag) saveSocialSide(species, name, result.side);
  }, [species, name, result.tag, result.side]);

  // 认定书讲的是某一只：起了名字就只用同名的那张照片，没起名字用本机存着的
  const own = useOwnPet(species, name || undefined);
  const cutting = useSwapping(species);
  const coatPhoto = pets?.coats.find((c) => c.group === coat)?.photo;
  const subjectSrc = own?.url ?? coatPhoto?.src ?? null;
  const subjectKind = own?.kind ?? "cutout";
  const isOwn = own !== null;

  useEffect(() => {
    if (!requireLogin) return;
    let cancelled = false;
    fetch(AUTH_PATHS.session)
      .then((r) => r.json() as Promise<SessionResponse>)
      // 账号功能没开时不拦，和服务端一致
      .then((s) => !cancelled && setAllowed(!s.enabled || s.user !== null))
      .catch(() => !cancelled && setAllowed(false));
    return () => {
      cancelled = true;
    };
  }, [requireLogin]);

  const body = JSON.stringify({ name, answers });
  useEffect(() => {
    if (!allowed) return;
    const ctl = new AbortController();
    let url: string | null = null;
    (async () => {
      const res = await fetch(`/api/${species}/quiz/card`, { method: "POST", headers: { "Content-Type": "application/json" }, body, signal: ctl.signal });
      // 登录过期：回到「请先登录」，在原页面弹框登录后重新出图
      if (res.status === 401) return setAllowed(false);
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        throw new Error(data?.error?.message ?? copy.failed);
      }
      const blob = await res.blob();
      url = URL.createObjectURL(blob);
      const img = new Image();
      img.src = url;
      await img.decode();
      if (!ctl.signal.aborted) setCert({ img, blob, url });
    })().catch((err: unknown) => {
      if (ctl.signal.aborted) return;
      // 网络错误等的英文信息不直接给用户看
      setFailure(err instanceof Error && /[一-鿿]/.test(err.message) ? err.message : copy.failed);
    });
    return () => {
      ctl.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [allowed, species, body, attempt, copy.failed]);

  useEffect(() => {
    if (!cert || !subjectSrc) return;
    let cancelled = false;
    const subject: Subject = { src: subjectSrc, kind: subjectKind, own: isOwn };
    (async () => {
      const img = new Image();
      img.src = subject.src;
      await img.decode();
      const blob = await composeCertificate(cert.img, { source: img, kind: subject.kind });
      if (!cancelled) setComposed({ url: URL.createObjectURL(blob), blob, subject });
    })().catch(() => !cancelled && setComposeFailed(subject.src));
    return () => {
      cancelled = true;
    };
  }, [cert, subjectSrc, subjectKind, isOwn]);

  // 换了新图之后再收旧图的地址，免得中间闪一下
  useEffect(() => () => void (composed && URL.revokeObjectURL(composed.url)), [composed]);

  // 照片的预览地址用完释放
  useEffect(() => () => photo?.release(), [photo]);

  function pick(next: PreparedPhoto | null) {
    const mine = ++picks.current;
    setPhoto(next);
    setCutFailed(false);
    if (!next) {
      void restorePet(species);
      return;
    }
    void swapPet(species, next.blob, name || null).then((made) => {
      if (mine === picks.current) setCutFailed(made === null);
    });
  }

  // 猫贴不上去（画布不可用等）时，至少把没有猫的认定书给出来
  const broken = subjectSrc === null || composeFailed === subjectSrc;
  const current = broken ? null : composed;
  const src = current?.url ?? (broken ? (cert?.url ?? null) : null);
  const fileName = `maoxiang-${result.code.toLowerCase()}.png`;

  async function share() {
    const blob = current?.blob ?? cert?.blob;
    if (!blob) return;
    try {
      await navigator.share({ files: [new File([blob], fileName, { type: "image/png" })], title: copy.certificateTitle });
    } catch {
      // 用户取消或环境不支持：「保存」仍然可用
    }
  }

  const [before, after] = result.tag ? headline.split(result.tag) : [headline, ""];

  return (
    <div className="quiz">
      <Banner>
        {title}
        <h2 ref={headingRef} tabIndex={-1} className="quiz-heading mt-3 text-section outline-none">
          {before}
          {result.tag && <span className={SIDE_TEXT[result.side]}>{result.tag}</span>}
          {after}
        </h2>
        <p className="flex items-baseline justify-center gap-3 text-item font-bold">
          <span data-testid="quiz-title">{result.title}</span>
          <span className="text-note font-normal" data-testid="quiz-code">
            {result.code}
          </span>
        </p>
      </Banner>
      <section className={allowed === false ? "mx-auto max-w-md pt-6" : "cert-page pt-6"} data-testid="quiz-result">
        {allowed === false ? (
          <>
            <p className="text-center text-paper-dim">{result.comment}</p>
            <Notice tone="warn" className="mt-6">
              {copy.loginRequired}
            </Notice>
            <Button className="mt-4 w-full" onClick={() => setLoginOpen(true)}>
              {copy.login}
            </Button>
            {loginOpen ? (
              <LoginDialog
                onSignedIn={() => {
                  setLoginOpen(false);
                  setAllowed(true);
                }}
                onClose={() => setLoginOpen(false)}
              />
            ) : null}
          </>
        ) : (
          <div className="cert-page__card mt-0!">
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
            ) : src ? (
              // eslint-disable-next-line @next/next/no-img-element -- blob 地址，不走图片优化
              <img
                src={src}
                alt={fill(copy.imageAlt, { name: shownName, title: result.title, code: result.code, comment: result.comment })}
                width={1080}
                height={1440}
                className="card-drop h-auto w-full shadow-sheet"
                data-testid="quiz-certificate"
                data-composed={current?.subject.own ? "true" : "false"}
              />
            ) : (
              <div className="flex aspect-[3/4] w-full items-center justify-center rounded-(--radius-control) bg-ink-3">
                <InkLoader label={copy.generating} />
              </div>
            )}
            {broken && subjectSrc && <p className="mt-2 text-center text-note text-paper-dim">{photoErrors.encode_failed}</p>}
          </div>
        )}

        <div className="cert-page__foot">
        {allowed !== false && (
          <>
            {own && !photo && (
              <p className="mb-5 flex flex-wrap items-center justify-center gap-3 text-note text-paper-dim">
                {copy.storedPhoto}
                <Button variant="ghost" onClick={() => pick(null)}>
                  {copy.removePhoto}
                </Button>
              </p>
            )}
            {!own && pets && pets.coats.length > 1 && (
              <div className="mb-5" role="group" aria-label={copy.coatLabel}>
                <p className="field-label">{copy.coatLabel}</p>
                <div className="choices choices--free mt-1">
                  {pets.coats.map((c) => (
                    <Choice key={c.group} pressed={c.group === coat} onClick={() => setCoat(c.group)}>
                      {c.label}
                    </Choice>
                  ))}
                </div>
              </div>
            )}
            <div>
              <PhotoPicker value={photo} onChange={pick} copy={{ ...photoCopy, label: copy.photoLabel, hint: copy.photoHint }} errors={photoErrors} />
            </div>
            {cutting && <InkLoader label={copy.cutting} className="mt-3" />}
            {cutFailed && <p className="mt-2 text-center text-note text-paper-dim">{photoErrors.decode_failed}</p>}
            {src && (
              <div className="mt-5 flex gap-3">
                <a href={src} download={fileName} className="btn btn-primary flex-1">
                  {copy.save}
                </a>
                {shareable && (
                  <button type="button" className="btn btn-secondary" onClick={share}>
                    {copy.share}
                  </button>
                )}
              </div>
            )}
            {src && wechat && <p className="mt-3 text-center text-note text-paper-dim">在微信里请长按图片保存。</p>}
          </>
        )}

        <div className="cert-page__next mt-7 flex flex-wrap items-center justify-center gap-4">
          <Button variant="ghost" onClick={onRetake}>
            {copy.retake}
          </Button>
          <Link href={chartHref} className="btn btn-secondary">
            {copy.toChart}
          </Link>
        </div>
        </div>
      </section>
    </div>
  );
}
