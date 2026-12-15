"use client";

import { memo, useCallback, useEffect, useReducer, useRef, useState, type CSSProperties } from "react";
import type { FeaturesJSON, LoreResult, ReadingRecord } from "@/lib/contracts";
import { getRecord, putFeatures, uploadPhoto } from "../api/client";
import { streamReading } from "../api/stream";
import { ApiError } from "../api/errors";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import type { PreparedPhoto } from "../photo/prepare";
import { peekPhoto, stashPhoto } from "../photo/store";
import { Button, LinkButton } from "../ui/Button";
import Card from "../ui/Card";
import InkLoader from "../ui/InkLoader";
import Notice from "../ui/Notice";
import ChartPanel from "./ChartPanel";
import FeaturePanel, { type Selection } from "./FeaturePanel";
import FlowCards from "./FlowCards";
import { errorMessage } from "./format";
import ReadingView from "./ReadingView";
import ResultActions from "./ResultActions";
import ResultAside from "./ResultAside";
import ResultSkeleton from "./ResultSkeleton";
import { ShareCardPanel } from "../share";
import ShareSlot from "./ShareSlot";
import { initStream, reduceStream, type StreamState } from "./state";
import type { FeatureVocab } from "./vocab";

type Load = { kind: "loading" } | { kind: "ready"; record: ReadingRecord } | { kind: "missing" } | { kind: "failed"; message: string };
type ResultCopy = SpeciesCopy["result"];

/** 结果页各块依次浮现：每块间隔 70 ms。样式对象放在模块里，重渲染时不再新建 */
const STAGGER = Array.from({ length: 5 }, (_, i) => ({ "--i": i }) as CSSProperties);

/**
 * 解读流式输出时，每收到一段文字 ResultBody 就重渲染一次。下面这些块与文字无关，属性不变，用 memo 跳过：
 * 盘面、流年流月、底部操作在各自文件里已经是 memo；面相面板不是本文件的，在这里包一层。
 */
const MemoFeaturePanel = memo(FeaturePanel);

/**
 * 结果页的编排，分两层：这一层只管取记录（取回中、找不到、取失败、就绪）；
 * 就绪后交给 ResultBody，它的状态（识别、特征、解读流）都以记录为初值，不用挂载后再补一次 dispatch。
 */
export default function ResultView({ species, id, copy, vocab }: { species: string; id: string; copy: SpeciesCopy; vocab: FeatureVocab | null }) {
  const t = copy.result;
  const [load, setLoad] = useState<Load>({ kind: "loading" });

  const fetchRecord = useCallback(async () => {
    setLoad({ kind: "loading" });
    try {
      setLoad({ kind: "ready", record: await getRecord(species, id) });
    } catch (err) {
      if (err instanceof ApiError && (err.code === "not_found" || err.status === 404)) setLoad({ kind: "missing" });
      else setLoad({ kind: "failed", message: errorMessage(err) });
    }
  }, [species, id]);

  useEffect(() => {
    // 首次渲染后取记录；fetchRecord 内部的 setState 发生在异步之后
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 加载态是这次取数的一部分
    void fetchRecord();
  }, [fetchRecord]);

  if (load.kind === "loading") return <ResultSkeleton label={t.loading} />;
  if (load.kind === "missing") {
    return (
      <div className="pt-12">
        <h1 className="font-kai text-3xl tracking-[0.1em]">{t.notFound.title}</h1>
        <p className="mt-4 leading-8 text-paper-dim">{t.notFound.body}</p>
        <LinkButton href={`/${species}`} className="mt-8">
          {t.notFound.back}
        </LinkButton>
      </div>
    );
  }
  if (load.kind === "failed") {
    return (
      <div className="pt-12">
        <h1 className="font-kai mb-4 text-3xl tracking-[0.1em]">{t.loadFailedTitle}</h1>
        <Notice tone="error">{fill(t.loadFailed, { message: load.message })}</Notice>
        <Button variant="secondary" className="mt-6" onClick={() => void fetchRecord()}>
          {t.retry}
        </Button>
      </div>
    );
  }
  return <ResultBody species={species} id={id} record={load.record} copy={copy} vocab={vocab} />;
}

/**
 * 记录到手之后：盘面与流年流月立刻显示 → 识别（有暂存的照片就上传）→ 芯片可改 → 用户点「生成解读」→ 事件流。
 * 五个状态：盘面就绪、识别可改、解读流式、降级、完成（降级与完成可以同时成立：规则版也是「完成」）。
 */
function ResultBody({ species, id, record, copy, vocab }: { species: string; id: string; record: ReadingRecord; copy: SpeciesCopy; vocab: FeatureVocab | null }) {
  const t = copy.result;
  const [features, setFeatures] = useState<FeaturesJSON | null>(record.features);
  const [lore, setLore] = useState<LoreResult | null>(record.lore);
  // 输入页暂存了照片、记录里还没有识别结果：挂载后自动上传识别一次。「识别中」第一帧就点亮，生成按钮不会先亮后灭
  const [recognizing, setRecognizing] = useState(() => !record.features && peekPhoto(id) !== undefined);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [stream, dispatch] = useReducer(reduceStream, record.reading, initStream);
  const abortRef = useRef<AbortController | null>(null);
  const uploadedRef = useRef(false);

  // ---- 识别 ----
  const recognize = useCallback(
    async (photo: PreparedPhoto) => {
      setRecognizing(true);
      setUploadError(null);
      stashPhoto(id, photo); // 留着给分享卡在浏览器里合成；不上传以外的任何去处
      try {
        setFeatures(await uploadPhoto(species, id, photo.blob));
      } catch (err) {
        setUploadError(errorMessage(err));
      } finally {
        setRecognizing(false);
      }
    },
    [species, id],
  );

  useEffect(() => {
    const photo = peekPhoto(id);
    if (photo && !record.features && !uploadedRef.current) {
      uploadedRef.current = true;
      void recognize(photo);
    }
    return () => abortRef.current?.abort();
  }, [id, record.features, recognize]);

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
  const uploadPicked = useCallback((photo: PreparedPhoto) => void recognize(photo), [recognize]);

  // ---- 生成解读 ----
  async function generate() {
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;
    dispatch({ type: "start" });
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
      for await (const event of streamReading(species, id, ctl.signal)) dispatch(event);
    } catch (err) {
      if (ctl.signal.aborted) return;
      dispatch({ type: "fail", code: err instanceof ApiError ? err.code : "internal", message: errorMessage(err) });
    }
  }

  const streaming = stream.phase === "streaming";

  return (
    // 宽屏（lg 起）分两栏：左边盘面与流年流月（吸顶，见 globals.css 的 .result-aside），右边面相、解读、分享；窄屏就是一列，顺序不变。
    // wide-page 让 globals.css 把页头、正文、页脚一起放宽到同一个宽度
    <div className="wide-page grid gap-6 pt-6 lg:grid-cols-[5fr_6fr] lg:gap-x-10">
      <header className="reveal min-w-0 lg:col-span-2">
        <h1 className="font-kai text-4xl tracking-[0.1em] break-words text-paper">{fill(t.title, { name: record.input.name })}</h1>
      </header>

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
            busy={streaming}
            onUpload={uploadPicked}
            onSave={saveFeatures}
          />
        </div>

        <ReadingCard
          species={species}
          stream={stream}
          copy={t}
          generateDisabled={recognizing}
          onGenerate={() => void generate()}
        />

        <ShareSlot title={t.actions.share}>
          {stream.phase === "done" && stream.reading ? (
            // 照片只在浏览器内存里（photo/store），分享面板在本页合成带照片的版本，不上传；没有照片就是剪影版
            <ShareCardPanel species={species} id={id} photo={peekPhoto(id)?.blob ?? null} labels={t.share} />
          ) : null}
        </ShareSlot>
      </div>

      <ResultActions species={species} id={id} copy={t.actions} className="lg:col-span-2" />
    </div>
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
  onGenerate,
}: {
  species: string;
  stream: StreamState;
  copy: ResultCopy;
  generateDisabled: boolean;
  onGenerate: () => void;
}) {
  const streaming = stream.phase === "streaming";
  const hasReading = stream.reading !== null;
  const showReading = streaming || hasReading || stream.phase === "error";
  // 稳定引用：ReadingView 的流式重渲染不会因为每次新建的箭头函数而多重画一遍引文
  const entryHref = useCallback((entryId: string) => `/${species}/lore/${entryId}`, [species]);

  return (
    <Card id="reading" title={t.reading.title} className="reveal" style={STAGGER[4]}>
      {!hasReading && !streaming && (
        <>
          <p className="text-sm leading-7 text-paper-dim">{t.reading.hint}</p>
          <Button className="mt-5 w-full" disabled={generateDisabled} onClick={onGenerate}>
            {t.reading.generate}
          </Button>
          {generateDisabled && <p className="mt-2 text-center text-sm text-paper-dim">{t.reading.waitFeatures}</p>}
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

      {showReading && <ReadingView state={stream} copy={t.reading} entryHref={entryHref} />}

      {stream.phase === "error" && stream.error && (
        <div className="mt-5">
          <Notice tone="error">{fill(t.reading.failed, { message: stream.error.message })}</Notice>
          <Button variant="secondary" className="mt-4" onClick={onGenerate}>
            {t.retry}
          </Button>
        </div>
      )}
    </Card>
  );
}
