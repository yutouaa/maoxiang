"use client";

// 趣味人格测试：起名 → 一题一屏 → 结果与认定书。计分在浏览器里先算一遍（即时出结果），
// 认定书由服务端按答案重算后出图。照片只在浏览器里合成到认定书上，不上传、不保存。
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import LoginDialog from "@/components/account/LoginDialog";
import type { SpeciesCopy } from "@/components/copy/schema";
import PhotoPicker from "@/components/input/PhotoPicker";
import type { PreparedPhoto } from "@/components/photo/prepare";
import { Button } from "@/components/ui/Button";
import InkLoader from "@/components/ui/InkLoader";
import Notice from "@/components/ui/Notice";
import { Corners, Mountains, PawProgress } from "./Decor";
import "./quiz.css";
import { AUTH_PATHS, type SessionResponse } from "@/lib/auth/api-paths";
import { composeCardWithPhoto } from "@/lib/card/compose";
import { CERT_STAMP, CERT_WINDOW } from "@/lib/card/geometry";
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
  /** 两类结果的插画（data URI），顺序与题库里的标签一致；没有就不画 */
  art: [string, string] | null;
}

/** 题签里的文字颜色：标签第一项暖色，第二项冷色 */
const SIDE_TEXT = ["text-[#f4a58c]", "text-[#a9d6cc]"] as const;

const subscribeNothing = () => () => {};
const isWeChat = () => /MicroMessenger/i.test(navigator.userAgent);
const canShareFiles = () => {
  if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return false;
  try {
    return navigator.canShare({ files: [new File([], "probe.png", { type: "image/png" })] });
  } catch {
    return false;
  }
};

export default function QuizFlow({ quiz, photoCopy, photoErrors, requireLogin, chartHref, art }: QuizFlowProps) {
  const { copy, questions } = quiz;
  const [name, setName] = useState("");
  /** -1 是起始页，questions.length 是结果页 */
  const [step, setStep] = useState(-1);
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
      <Frame>
        <header className="quiz-banner">
          <p className="quiz-brand">{copy.certificateBrand}</p>
          <h1 className="quiz-heading mt-3 text-[1.75rem] leading-[1.6]">{copy.title}</h1>
        </header>
        <div className="quiz-body">
          {art && tags && (
            <div className="reveal flex justify-center gap-8">
              {/* 顺序按标题念法：后一项在左 */}
              {([1, 0] as const).map((side) => (
                <figure key={side} className="w-32 text-center">
                  {/* eslint-disable-next-line @next/next/no-img-element -- 内联 SVG，不走图片优化 */}
                  <img src={art[side]} alt="" width={160} height={160} className="medallion h-auto w-full" />
                  <figcaption className="quiz-figcaption mt-4 text-xl font-black tracking-[0.15em]">{tags[side]}</figcaption>
                </figure>
              ))}
            </div>
          )}
          <p className="mx-auto mt-5 max-w-sm text-center leading-8 text-paper-dim">{copy.intro}</p>
          <form
            className="mx-auto mt-5 max-w-sm space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              go(0);
            }}
          >
            <div>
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
            <p className="text-center text-sm leading-7 text-paper-dim">{copy.note}</p>
          </form>
        </div>
      </Frame>
    );
  }

  const title = <h1 className="quiz-brand">{copy.title}</h1>;

  if (step < questions.length) {
    const q = questions[step];
    const progress = fill(copy.progress, { n: step + 1, total: questions.length });
    return (
      <Frame>
        <header className="quiz-banner">
          {title}
          <div className="mt-4">
            <PawProgress total={questions.length} current={step} />
          </div>
          <p className="mt-2 text-sm tabular-nums tracking-[0.2em]">{progress}</p>
        </header>
        <section className="quiz-body mx-auto max-w-md" data-testid="quiz-question">
          <div key={step} className="swap-in">
            <h2 ref={headingRef} tabIndex={-1} className="flex min-h-24 items-center justify-center text-center text-2xl font-black leading-10 tracking-[0.08em] outline-none">
              <span className="sr-only">{progress}。</span>
              {q.text}
            </h2>
            <div className="mt-4 grid gap-4">
              {q.options.map((label, i) => (
                <button
                  key={i}
                  type="button"
                  className="quiz-choice"
                  data-testid="quiz-option"
                  aria-pressed={answers[step] === i}
                  onClick={() => choose(i as QuizAnswer)}
                >
                  {label}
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
      </Frame>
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
      onRetake={() => {
        setAnswers([]);
        go(-1);
      }}
    />
  );
}

/** 一帖：深青外框、金角，底下一条远山 */
function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="quiz-theme">
      <Corners />
      {children}
      <Mountains />
    </div>
  );
}

interface Certificate {
  img: HTMLImageElement;
  blob: Blob;
  url: string;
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
  onRetake,
  title,
}: Omit<QuizFlowProps, "art"> & { title: ReactNode; answers: QuizAnswer[]; name: string; headingRef: React.RefObject<HTMLHeadingElement | null>; onRetake: () => void }) {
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
  const [composed, setComposed] = useState<{ photo: Blob; url: string; blob: Blob } | null>(null);
  const [composeFailed, setComposeFailed] = useState<Blob | null>(null);
  const wechat = useSyncExternalStore(subscribeNothing, isWeChat, () => false);
  const shareable = useSyncExternalStore(subscribeNothing, canShareFiles, () => false);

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
    if (!photo || !cert) return;
    let cancelled = false;
    let url: string | null = null;
    composeCardWithPhoto({ template: cert.img, photo: photo.blob, window: CERT_WINDOW, keep: [CERT_STAMP] }).then(
      (blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setComposed({ photo: photo.blob, url, blob });
      },
      () => !cancelled && setComposeFailed(photo.blob),
    );
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [photo, cert]);

  // 照片的预览地址用完释放
  useEffect(() => () => photo?.release(), [photo]);

  const current = photo && composed?.photo === photo.blob ? composed : null;
  const src = current?.url ?? cert?.url ?? null;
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
    <Frame>
      <header className="quiz-banner">
        {title}
        <h2 ref={headingRef} tabIndex={-1} className="quiz-heading mt-3 text-3xl leading-12 outline-none">
          {before}
          {result.tag && <span className={SIDE_TEXT[result.side]}>{result.tag}</span>}
          {after}
        </h2>
        <p className="flex items-baseline justify-center gap-3 text-xl font-bold tracking-[0.2em]">
          <span data-testid="quiz-title">{result.title}</span>
          <span className="text-sm font-normal" data-testid="quiz-code">
            {result.code}
          </span>
        </p>
      </header>
      <section className="quiz-body mx-auto max-w-md" data-testid="quiz-result">
        {allowed === false ? (
          <>
            <p className="text-center leading-8 text-paper-dim">{result.comment}</p>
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
          <>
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
                className="card-drop h-auto w-full shadow-[0_24px_40px_-24px_rgba(6,42,39,0.8)]"
                data-testid="quiz-certificate"
                data-composed={current ? "true" : "false"}
              />
            ) : (
              <div className="flex aspect-[3/4] w-full items-center justify-center bg-ink-3">
                <InkLoader label={copy.generating} />
              </div>
            )}
            <div className="mt-5">
              <PhotoPicker value={photo} onChange={setPhoto} copy={{ ...photoCopy, label: copy.photoLabel, hint: copy.photoHint }} errors={photoErrors} />
            </div>
            {photo && composeFailed === photo.blob && <p className="mt-2 text-center text-sm text-paper-dim">{photoErrors.encode_failed}</p>}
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
            {src && wechat && <p className="mt-3 text-center text-sm text-paper-dim">在微信里请长按图片保存。</p>}
          </>
        )}

        <div className="mt-7 flex flex-wrap items-center justify-center gap-4">
          <Button variant="ghost" onClick={onRetake}>
            {copy.retake}
          </Button>
          <Link href={chartHref} className="btn btn-secondary">
            {copy.toChart}
          </Link>
        </div>
      </section>
    </Frame>
  );
}
