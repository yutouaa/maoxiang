"use client";

import { memo, useCallback, useEffect, useReducer, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { matchCoat } from "@/lib/card/coat";
import type { CareData } from "@/lib/care/types";
import type { FeaturesJSON, LoreResult, PhotoReason, ReadingRecord } from "@/lib/contracts";
import { READING_COST } from "@/lib/credits/rules";
import type { CoatPortraits } from "@/lib/portraits";
import LoginDialog from "../account/LoginDialog";
import { getRecord, putFeatures, uploadPhoto } from "../api/client";
import { ownedByAccount } from "../api/account";
import { isMine } from "../api/local";
import { ApiError } from "../api/errors";
import { restorePet, swapPet, useOwnPet } from "../art/own-pet";
import PetSwapNote from "../art/PetSwapNote";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import CreditHint, { CreditShortage, isShort, TOP_UP_NOTE } from "../credits/CreditHint";
import { useCredits, type Credits } from "../credits/useCredits";
import type { PreparedPhoto } from "../photo/prepare";
import { peekPhoto, stashPhoto } from "../photo/store";
import { Button, LinkButton } from "../ui/Button";
import Card from "../ui/Card";
import InkLoader from "../ui/InkLoader";
import Notice from "../ui/Notice";
import PageHead from "../ui/PageHead";
import CareTips from "./CareTips";
import ChartPanel from "./ChartPanel";
import FeaturePanel, { type Selection } from "./FeaturePanel";
import FlowCards from "./FlowCards";
import GenerateBar from "./GenerateBar";
import { errorMessage } from "./format";
import ReadingView from "./ReadingView";
import ResultActions from "./ResultActions";
import ResultAside from "./ResultAside";
import type { ResultViewCopy } from "./result-copy";
import ResultSkeleton from "./ResultSkeleton";
import { ShareCardPanel } from "../share";
import ShareSlot from "./ShareSlot";
import { initStream, reduceStream, type StreamState } from "./state";
import type { FeatureVocab } from "./vocab";

/**
 * 解读事件流的客户端（要用契约的 zod 校验器，约 35 KB gz）：只有点「生成解读」才用得到，动态加载，不进结果页首包。
 * 主人在页面空闲时先取一次（见 ResultBody），第一次点按钮不用等下载；访客打不开生成，也就一直不下载。
 */
const loadStream = () => import("../api/stream");

type Load = { kind: "loading" } | { kind: "ready"; record: ReadingRecord } | { kind: "missing" } | { kind: "failed"; message: string };
type ResultCopy = SpeciesCopy["result"];

/** 结果页各块依次浮现：每块间隔 70 ms。样式对象放在模块里，重渲染时不再新建 */
const STAGGER = Array.from({ length: 5 }, (_, i) => ({ "--i": i }) as CSSProperties);

/**
 * 解读流式输出时，每收到一段文字 ResultBody 就重渲染一次。下面这些块与文字无关，属性不变，用 memo 跳过：
 * 盘面、流年流月、底部操作在各自文件里已经是 memo；面相面板不是本文件的，在这里包一层。
 */
const MemoFeaturePanel = memo(FeaturePanel);

/** 照片因为这些原因被拒时，抠出来的就不是自家那只：画里换回默认的 */
const NOT_THE_PET: readonly PhotoReason[] = ["not_target", "person_in_frame", "unsafe_content"];

/** 题头默认坐谁：按毛色特征挑，还没有特征时用备用的那张 */
function defaultPortrait(coats: CoatPortraits | null, features: FeaturesJSON | null) {
  if (!coats) return null;
  const values = (features?.features ?? []).filter((f) => f.feature === coats.feature).map((f) => f.value);
  return matchCoat(coats.groups, values)?.picture ?? coats.fallback;
}

/**
 * 结果页的编排，分两层：这一层只管取记录（取回中、找不到、取失败、就绪）；
 * 就绪后交给 ResultBody，它的状态（识别、特征、解读流）都以记录为初值，不用挂载后再补一次 dispatch。
 */
export default function ResultView({ species, id, copy, vocab, coats = null, care = null }: { species: string; id: string; copy: ResultViewCopy; vocab: FeatureVocab | null; coats?: CoatPortraits | null; care?: CareData | null }) {
  const t = copy.result;
  const [load, setLoad] = useState<Load>({ kind: "loading" });

  // 最近一次取记录的请求：重试、换页、卸载时取消上一次，晚到的结果不会盖掉新的状态
  const fetchRef = useRef<AbortController | null>(null);
  const fetchRecord = useCallback(async () => {
    fetchRef.current?.abort();
    const ctl = new AbortController();
    fetchRef.current = ctl;
    setLoad({ kind: "loading" });
    try {
      const record = await getRecord(species, id, ctl.signal);
      if (!ctl.signal.aborted) setLoad({ kind: "ready", record });
    } catch (err) {
      if (ctl.signal.aborted) return;
      if (err instanceof ApiError && (err.code === "not_found" || err.status === 404)) setLoad({ kind: "missing" });
      else setLoad({ kind: "failed", message: errorMessage(err) });
    }
  }, [species, id]);

  useEffect(() => {
    // 首次渲染后取记录；fetchRecord 内部的 setState 发生在异步之后
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 加载态是这次取数的一部分
    void fetchRecord();
    // 开发模式的 StrictMode 会先卸载再挂载一次：第一次的请求在这里被取消，第二次照常取
    return () => fetchRef.current?.abort();
  }, [fetchRecord]);

  let content: ReactNode;
  if (load.kind === "loading") content = <ResultSkeleton label={t.loading} />;
  else if (load.kind === "missing") {
    content = (
      <div>
        <PageHead title={t.notFound.title} />
        <p className="mt-10 leading-8 text-paper-dim">{t.notFound.body}</p>
        <LinkButton href={`/${species}`} className="mt-8">
          {t.notFound.back}
        </LinkButton>
      </div>
    );
  } else if (load.kind === "failed") {
    content = (
      <div>
        <PageHead title={t.loadFailedTitle} />
        <Notice tone="error" className="mt-10">{fill(t.loadFailed, { message: load.message })}</Notice>
        <Button variant="secondary" className="mt-6" onClick={() => void fetchRecord()}>
          {t.retry}
        </Button>
      </div>
    );
  } else content = <ResultBody species={species} id={id} record={load.record} copy={copy} vocab={vocab} coats={coats} care={care} />;

  return (
    <>
      {/* 播报：这块常驻、一开始是空的，记录取回后才写进文字，读屏软件才会念「命盘已取回」；骨架里的墨滴只是视觉上的等待 */}
      <p role="status" className="sr-only">
        {load.kind === "ready" ? t.ready : ""}
      </p>
      {content}
    </>
  );
}

const needsLogin = (err: unknown) => err instanceof ApiError && err.code === "unauthorized";

/**
 * 记录到手之后：盘面与流年流月立刻显示 → 识别（有暂存的照片就上传）→ 芯片可改 → 用户点「生成解读」→ 事件流。
 * 五个状态：盘面就绪、识别可改、解读流式、降级、完成（降级与完成可以同时成立：规则版也是「完成」）。
 */
function ResultBody({ species, id, record, copy, vocab, coats, care }: { species: string; id: string; record: ReadingRecord; copy: ResultViewCopy; vocab: FeatureVocab | null; coats: CoatPortraits | null; care: CareData | null }) {
  const t = copy.result;
  // 主人还是点开分享链接的访客。ResultBody 只在浏览器里取到记录后才挂载，读 localStorage 不会有水合不一致。
  // 本机没有凭证时再问一次账号：换设备登录打开自己的结果，仍是主人
  const [owner, setOwner] = useState<"device" | "account" | null>(() => (isMine(id) ? "device" : null));
  const mine = owner !== null;
  const { name } = record.input;
  // 访客自己存的那只不该出现在别人家的结果里
  const savedPet = useOwnPet(species, name);
  const ownPet = mine ? savedPet : null;
  const [features, setFeatures] = useState<FeaturesJSON | null>(record.features);
  const [lore, setLore] = useState<LoreResult | null>(record.lore);
  // 输入页暂存了照片、记录里还没有识别结果：挂载后自动上传识别一次。「识别中」第一帧就点亮，生成按钮不会先亮后灭
  const [recognizing, setRecognizing] = useState(() => !record.features && peekPhoto(id) !== undefined);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [stream, dispatch] = useReducer(reduceStream, record.reading, initStream);
  // 服务端说要先登录时记下刚才要做的事，登录完接着做
  const [loginFor, setLoginFor] = useState<{ photo: PreparedPhoto | null } | null>(null);
  const abortRef = useRef<AbortController | null>(null); // 解读流
  const uploadRef = useRef<AbortController | null>(null); // 识别上传

  // 点数：还能生成的主人才问。写完（或没写成）再问一次，把这次用了没有、还剩多少告诉人
  const canGenerate = mine && record.reading === null;
  const { credits, refresh: refreshCredits } = useCredits(canGenerate);
  const [balanceAfter, setBalanceAfter] = useState<number | null>(null);

  useEffect(() => {
    if (owner) return;
    const ctl = new AbortController();
    void ownedByAccount(id, ctl.signal).then((yes) => {
      if (yes && !ctl.signal.aborted) setOwner("account");
    });
    return () => ctl.abort();
  }, [id, owner]);

  // ---- 识别 ----
  // 后一次上传会取消还在飞的前一次；被取消的那次不再写状态（否则它收尾时会把「识别中」误关掉）。
  const recognize = useCallback(
    async (photo: PreparedPhoto) => {
      uploadRef.current?.abort();
      const ctl = new AbortController();
      uploadRef.current = ctl;
      setRecognizing(true);
      setUploadError(null);
      stashPhoto(id, photo); // 留着给分享卡在浏览器里合成；不上传以外的任何去处
      try {
        const next = await uploadPhoto(species, id, photo.blob, ctl.signal);
        if (ctl.signal.aborted) return;
        setFeatures(next);
        if (next.status === "rejected" && next.quality?.reasons.some((r) => NOT_THE_PET.includes(r))) void restorePet(species);
      } catch (err) {
        if (ctl.signal.aborted) return;
        setUploadError(errorMessage(err));
        if (needsLogin(err)) setLoginFor({ photo });
        else if (err instanceof ApiError && err.code === "insufficient_credits") void refreshCredits(ctl.signal);
      } finally {
        if (uploadRef.current === ctl) {
          uploadRef.current = null;
          setRecognizing(false);
        }
      }
    },
    [species, id, refreshCredits],
  );

  useEffect(() => {
    const photo = peekPhoto(id);
    if (!photo || record.features) return;
    // 晚一个宏任务再发：开发模式 StrictMode 的「先卸载再挂载」在同一个任务里完成，第一次的定时器在清理里就被撤掉，
    // 真正只发一次请求；生产里卸载得足够早，请求压根不发，已经发出的由下面的卸载清理取消。
    const timer = setTimeout(() => void recognize(photo), 0);
    return () => clearTimeout(timer);
  }, [id, record.features, recognize]);

  // 主人还没有解读：页面空闲时把事件流客户端（含 zod）先取下来，第一次点「生成解读」不用再等。已有解读或是访客就不取
  useEffect(() => {
    if (!canGenerate) return;
    const warm = () => void loadStream().catch(() => {}); // 取不到也不报：真点按钮时会再试，失败走 generate 里的提示
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(warm);
      return () => window.cancelIdleCallback(handle);
    }
    const timer = setTimeout(warm, 2000); // 没有 requestIdleCallback（Safari）就等 2 秒
    return () => clearTimeout(timer);
  }, [canGenerate]);

  // 离开页面：取消还在飞的识别与解读流，不再为没人看的结果占模型与名额
  useEffect(
    () => () => {
      abortRef.current?.abort();
      uploadRef.current?.abort();
    },
    [],
  );

  // ---- 手改特征（稳定的引用，面相面板才能被 memo 跳过） ----
  const saveFeatures = useCallback(
    async (selections: Selection[]): Promise<string | null> => {
      try {
        const res = await putFeatures(species, id, selections);
        setFeatures(res.features);
        setLore(res.lore);
        return null;
      } catch (err) {
        return errorMessage(err);
      }
    },
    [species, id],
  );
  const uploadPicked = useCallback(
    (photo: PreparedPhoto) => {
      void recognize(photo);
      void swapPet(species, photo.blob, name);
    },
    [recognize, species, name],
  );

  // ---- 生成解读 ----
  async function generate() {
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;
    dispatch({ type: "start" });
    setBalanceAfter(null);
    // 点完按钮，按钮就从页面上消失了：焦点交给「解读」标题（读屏念出它，键盘用户接着往下 Tab 就是解读内容），
    // 再把这一块带到眼前——手机上按钮在屏幕下半，文字出来的地方不该在视野外
    requestAnimationFrame(() => {
      const heading = document.getElementById("reading-title");
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document.getElementById("reading")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    });
    try {
      const { streamReading } = await loadStream();
      for await (const event of streamReading(species, id, ctl.signal)) dispatch(event);
    } catch (err) {
      if (ctl.signal.aborted) return;
      dispatch({ type: "fail", code: err instanceof ApiError ? err.code : "internal", message: errorMessage(err) });
      if (needsLogin(err)) setLoginFor({ photo: null });
    }
    const after = await refreshCredits(ctl.signal);
    if (!ctl.signal.aborted) setBalanceAfter(after?.balance ?? null);
  }

  const streaming = stream.phase === "streaming";
  // 解读在写或已写好：面相是它的依据，锁住（服务端同样拒绝改）。写失败（没落库）就解锁
  const locked = !mine || streaming || stream.reading !== null;

  return (
    <>
      <PageHead title={fill(t.title, { name })} pet={{ species: mine ? species : undefined, name, portrait: defaultPortrait(coats, features) }}>
        {mine && <PetSwapNote species={species} name={name} copy={copy.pet} className="mt-4" />}
        {!mine && (
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3" data-testid="visitor-banner">
            <LinkButton href={`/${species}`}>{t.visitor.cta}</LinkButton>
            <p className="text-sm leading-7 text-paper-dim">{t.visitor.note}</p>
          </div>
        )}
      </PageHead>

      {/* 宽屏（lg 起）分两栏：左边盘面与流年流月（吸顶，见 globals.css 的 .result-aside），右边面相、解读、分享；窄屏就是一列，顺序不变。
          wide-page 让 globals.css 把正文放宽到与页头、页脚同一个宽度 */}
      <div className="wide-page grid gap-6 pt-8 sm:pt-12 lg:grid-cols-[5fr_6fr] lg:gap-x-10">
        <ResultAside labelledBy="chart-title flow-title">
          <div className="reveal" style={STAGGER[1]}>
            <ChartPanel chart={record.chart} copy={t.chart} />
          </div>
          <div className="reveal" style={STAGGER[2]}>
            <FlowCards chart={record.chart} copy={t.flow} />
          </div>
        </ResultAside>

        <div className="min-w-0 space-y-6">
          <div className="reveal" style={STAGGER[3]}>
            <MemoFeaturePanel
              copy={t.features}
              photoCopy={copy.input.photo}
              photoErrors={copy.input.photoErrors}
              features={features}
              recognizing={recognizing}
              uploadError={uploadError}
              vocab={vocab}
              loreCount={lore ? lore.hits.length : null}
              locked={locked}
              lockedNote={mine ? undefined : t.visitor.locked}
              onUpload={uploadPicked}
              onSave={saveFeatures}
            />
          </div>

          <ReadingCard
            species={species}
            stream={stream}
            copy={t}
            generateDisabled={recognizing}
            readOnlyNote={mine ? undefined : t.visitor.noReading}
            hits={lore?.hits}
            onGenerate={() => void generate()}
            credits={credits}
            balanceAfter={balanceAfter}
          />

          <ShareSlot title={t.actions.share}>
            {stream.phase === "done" && stream.reading ? (
              // 自家的照片和抠图只在这台设备上，分享面板在本页合成，不上传；都没有就是默认的那一版
              <ShareCardPanel species={species} id={id} pet={ownPet} photo={peekPhoto(id)?.blob ?? null} labels={t.share} />
            ) : null}
          </ShareSlot>

          {care && <CareTips data={care} chart={record.chart} features={features} />}
        </div>

        <ResultActions species={species} id={id} copy={t.actions} visitorCta={mine ? undefined : t.visitor.cta} byAccount={owner === "account"} className="lg:col-span-2" />
      </div>
      {mine && stream.phase === "idle" && !stream.reading && (
        <GenerateBar features={features} vocab={vocab} recognizing={recognizing} copy={t.reading} cost={credits ? READING_COST : undefined} onGenerate={() => void generate()} />
      )}
      {loginFor && (
        <LoginDialog
          onClose={() => setLoginFor(null)}
          onSignedIn={() => {
            setLoginFor(null);
            if (loginFor.photo) {
              void recognize(loginFor.photo);
              void refreshCredits();
            } else void generate(); // 写完会自己再问一次余额
          }}
        />
      )}
    </>
  );
}

/**
 * 「解读」卡：生成按钮 → 推演中 → 逐段出现的文字 → 完成版；失败带重试。
 * 播报：卡里常驻一个 role=status（空着挂上，之后文字才会被播报），只在「开始写」与「写完」两处变化，不随每段文字刷屏；
 * 视觉上的「推演中…」墨滴对读屏隐藏，免得与它重复播报。错误用 Notice 自带的 role=alert。
 */
function ReadingCard({
  species,
  stream,
  copy: t,
  generateDisabled,
  readOnlyNote,
  hits,
  onGenerate,
  credits,
  balanceAfter,
}: {
  species: string;
  stream: StreamState;
  copy: ResultCopy;
  generateDisabled: boolean;
  /** 访客：没有解读时只显示这句话，不给生成按钮 */
  readOnlyNote?: string;
  /** 本次命中的全部古籍条文 */
  hits?: LoreResult["hits"];
  onGenerate: () => void;
  credits: Credits;
  /** 这次生成结束后的余额；没生成过、不收点数、没问到都是 null */
  balanceAfter: number | null;
}) {
  const streaming = stream.phase === "streaming";
  const hasReading = stream.reading !== null;
  const showReading = streaming || hasReading || stream.phase === "error";
  // 稳定引用：ReadingView 的流式重渲染不会因为每次新建的箭头函数而多重画一遍引文
  const entryHref = useCallback((entryId: string) => `/${species}/lore/${entryId}`, [species]);

  return (
    <Card id="reading" seal="解" title={t.reading.title} className="reveal" style={STAGGER[4]}>
      {!hasReading && !streaming && readOnlyNote !== undefined && <p className="text-sm leading-7 text-paper-dim">{readOnlyNote}</p>}
      {!hasReading && !streaming && readOnlyNote === undefined && (
        <>
          <p className="text-sm leading-7 text-paper-dim">{t.reading.hint}</p>
          <CreditHint credits={credits} className="text-sm leading-7 text-paper-dim" />
          {/* 点了生成才发现不够：下面的错误提示会说，这里不重复 */}
          {isShort(credits) && stream.phase !== "error" && <CreditShortage balance={credits.balance} className="mt-4" />}
          {/* 窄屏的按钮吸在屏幕底部（GenerateBar），这里只给宽屏。隐藏放在外层：.btn 自己定了 display，盖得过工具类 */}
          <div className="max-lg:hidden">
            <Button className="mt-5 w-full" disabled={generateDisabled} onClick={onGenerate}>
              {t.reading.generate}
            </Button>
            {generateDisabled && <p className="mt-2 text-center text-sm text-paper-dim">{t.reading.waitFeatures}</p>}
          </div>
        </>
      )}
      {streaming && (
        <div aria-hidden="true">
          <InkLoader label={t.reading.generating} className="mb-5" />
        </div>
      )}
      <p role="status" className="sr-only">
        {streaming ? t.reading.streaming : stream.phase === "done" ? t.reading.done : ""}
      </p>

      {showReading && (
        <ReadingView
          state={stream}
          hits={hits}
          copy={t.reading}
          entryHref={entryHref}
          degradedNote={hasReading && credits ? `${READING_COST} 点已自动退回。` : undefined}
        />
      )}
      {hasReading && !stream.degraded && balanceAfter !== null && (
        <p className="mt-6 text-sm leading-7 text-paper-dim" data-testid="credit-receipt">
          这篇解读用了 {READING_COST} 点，你还有 {balanceAfter} 点。
        </p>
      )}

      {stream.phase === "error" && stream.error && (
        <div className="mt-5">
          <Notice tone="error">
            {stream.error.code === "insufficient_credits" ? `${stream.error.message}${TOP_UP_NOTE}` : fill(t.reading.failed, { message: stream.error.message })}
          </Notice>
          <Button variant="secondary" className="mt-4" onClick={onGenerate}>
            {t.retry}
          </Button>
        </div>
      )}
    </Card>
  );
}
