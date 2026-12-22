"use client";

// 趣味人格测试：起名 → 一题一屏 → 结果与认定书。计分在浏览器里先算一遍（即时出结果），
// 认定书由服务端按答案重算后出图。照片只在浏览器里合成到认定书上，不上传、不保存。
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { SpeciesCopy } from "@/components/copy/schema";
import PhotoPicker from "@/components/input/PhotoPicker";
import type { PreparedPhoto } from "@/components/photo/prepare";
import { Button } from "@/components/ui/Button";
import InkLoader from "@/components/ui/InkLoader";
import Notice from "@/components/ui/Notice";
import { AUTH_PATHS, type SessionResponse } from "@/lib/auth/api-paths";
import { composeCardWithPhoto } from "@/lib/card/compose";
import { NAME_MAX_CHARS } from "@/lib/card/text";
import { fill } from "@/lib/quiz/fill";
import { scoreQuiz } from "@/lib/quiz/score";
import type { Quiz, QuizAnswer } from "@/lib/quiz/types";

export interface QuizFlowProps {
  quiz: Quiz;
  photoCopy: SpeciesCopy["input"]["photo"];
  photoErrors: SpeciesCopy["input"]["photoErrors"];
  requireLogin: boolean;
  /** 账号页地址；登录开关打开时用 */
  loginHref: string;
  /** 生日命盘入口 */
  chartHref: string;
}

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

export default function QuizFlow({ quiz, photoCopy, photoErrors, requireLogin, loginHref, chartHref }: QuizFlowProps) {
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
    return (
      <form
        className="mt-10 space-y-6"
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
            className="field-input"
            value={name}
            maxLength={NAME_MAX_CHARS}
            placeholder={copy.namePlaceholder}
            autoComplete="off"
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <Button type="submit" className="w-full">
          {copy.start}
        </Button>
        <p className="text-sm leading-7 text-paper-dim">{copy.note}</p>
      </form>
    );
  }

  if (step < questions.length) {
    const q = questions[step];
    const progress = fill(copy.progress, { n: step + 1, total: questions.length });
    return (
      <section className="mt-10" data-testid="quiz-question">
        <p className="text-sm tracking-[0.15em] text-gold">{progress}</p>
        <div aria-hidden="true" className="mt-2 h-1 w-full rounded bg-ink-3">
          <div className="h-1 rounded bg-gold" style={{ width: `${((step + 1) / questions.length) * 100}%` }} />
        </div>
        <h2 ref={headingRef} tabIndex={-1} className="font-kai mt-8 text-2xl leading-10 tracking-[0.08em] text-paper outline-none">
          <span className="sr-only">{progress}。</span>
          {q.text}
        </h2>
        <div className="mt-6 grid gap-4">
          {q.options.map((label, i) => (
            <button
              key={`${step}-${i}`}
              type="button"
              className="choice flex min-h-16 w-full items-center justify-center px-4 text-center text-lg"
              data-active={answers[step] === i}
              aria-pressed={answers[step] === i}
              onClick={() => choose(i as QuizAnswer)}
            >
              {label}
            </button>
          ))}
        </div>
        <Button variant="ghost" className="mt-6" onClick={() => go(step - 1)}>
          {copy.previous}
        </Button>
      </section>
    );
  }

  return (
    <Result
      quiz={quiz}
      answers={answers}
      name={name.trim()}
      headingRef={headingRef}
      photoCopy={photoCopy}
      photoErrors={photoErrors}
      requireLogin={requireLogin}
      loginHref={loginHref}
      chartHref={chartHref}
      onRetake={() => {
        setAnswers([]);
        go(-1);
      }}
    />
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
  loginHref,
  chartHref,
  onRetake,
}: Omit<QuizFlowProps, never> & { answers: QuizAnswer[]; name: string; headingRef: React.RefObject<HTMLHeadingElement | null>; onRetake: () => void }) {
  const { copy, species } = quiz;
  const result = scoreQuiz(quiz, answers);
  const shownName = name || copy.fallbackName;
  const headline = fill(copy.resultHeadline, { name: shownName, tag: result.tag ?? result.title });

  /** null：还在查登录状态；false：需要登录 */
  const [allowed, setAllowed] = useState<boolean | null>(requireLogin ? null : true);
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
    composeCardWithPhoto({ template: cert.img, photo: photo.blob }).then(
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

  return (
    <section className="mt-10" data-testid="quiz-result">
      <div className="text-center">
        <h2 ref={headingRef} tabIndex={-1} className="font-kai text-3xl leading-12 tracking-[0.1em] text-paper outline-none">
          {headline}
        </h2>
        <p className="font-kai mt-2 text-4xl tracking-[0.2em] text-gold" data-testid="quiz-title">
          {result.title}
        </p>
        <p className="mt-2 text-sm tracking-[0.3em] text-paper-dim" data-testid="quiz-code">
          {result.code}
        </p>
        <p className="mt-4 leading-8 text-paper-dim">{result.comment}</p>
      </div>

      {allowed === false ? (
        <Notice tone="warn" className="mt-8">
          {copy.loginRequired}{" "}
          <Link href={loginHref} className="underline underline-offset-4">
            {copy.login}
          </Link>
        </Notice>
      ) : (
        <div className="mx-auto mt-8 w-full max-w-sm">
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
              alt={fill(copy.imageAlt, { name: shownName, title: result.title, code: result.code })}
              width={1080}
              height={1440}
              className="card-drop h-auto w-full rounded border border-line"
              data-testid="quiz-certificate"
              data-composed={current ? "true" : "false"}
            />
          ) : (
            <div className="flex aspect-[3/4] w-full items-center justify-center rounded bg-ink-3">
              <InkLoader label={copy.generating} />
            </div>
          )}
          {photo && composeFailed === photo.blob && <p className="mt-2 text-center text-sm text-paper-dim">{photoErrors.encode_failed}</p>}
          {src && (
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              <a href={src} download={fileName} className="btn btn-primary">
                {copy.save}
              </a>
              {shareable && (
                <button type="button" className="btn btn-secondary" onClick={share}>
                  {copy.share}
                </button>
              )}
            </div>
          )}
          {src && wechat && <p className="mt-3 text-center text-xs text-paper-dim">在微信里请长按图片保存。</p>}
          <div className="mt-6">
            <PhotoPicker value={photo} onChange={setPhoto} copy={{ ...photoCopy, label: copy.photoLabel, hint: copy.photoHint }} errors={photoErrors} />
          </div>
        </div>
      )}

      <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
        <Button variant="ghost" onClick={onRetake}>
          {copy.retake}
        </Button>
        <Link href={chartHref} className="btn btn-secondary">
          {copy.toChart}
        </Link>
      </div>
    </section>
  );
}
