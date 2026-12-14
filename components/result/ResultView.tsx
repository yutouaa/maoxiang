"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useReducer, useRef, useState, type CSSProperties } from "react";
import type { FeaturesJSON, LoreResult, ReadingRecord } from "@/lib/contracts";
import { deleteReading, getRecord, putFeatures, uploadPhoto } from "../api/client";
import { streamReading } from "../api/stream";
import { ApiError } from "../api/errors";
import { forgetReading, getDeleteToken } from "../api/local";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import type { PreparedPhoto } from "../photo/prepare";
import { dropPhoto, peekPhoto, stashPhoto } from "../photo/store";
import { Button, LinkButton } from "../ui/Button";
import Card from "../ui/Card";
import InkLoader from "../ui/InkLoader";
import Notice from "../ui/Notice";
import ChartPanel from "./ChartPanel";
import FeaturePanel, { type Selection } from "./FeaturePanel";
import FlowCards from "./FlowCards";
import ReadingView from "./ReadingView";
import ResultAside from "./ResultAside";
import ResultSkeleton from "./ResultSkeleton";
import { ShareCardPanel } from "../share";
import ShareSlot from "./ShareSlot";
import { INITIAL_STREAM, reduceStream } from "./state";
import type { FeatureVocab } from "./vocab";

type Load = { kind: "loading" } | { kind: "ready"; record: ReadingRecord } | { kind: "missing" } | { kind: "failed"; message: string };

/** 结果页各块依次浮现：每块间隔 70 ms */
const stagger = (i: number): CSSProperties => ({ "--i": i }) as CSSProperties;

const errorMessage = (err: unknown) => (err instanceof ApiError ? err.message : "请稍后再试。");

/**
 * 结果页的编排：取记录 → 盘面与流年流月立刻显示 → 识别（有暂存的照片就上传）→ 芯片可改 → 用户点「生成解读」→ 事件流。
 * 五个状态：盘面就绪、识别可改、解读流式、降级、完成（降级与完成可以同时成立：规则版也是「完成」）。
 */
export default function ResultView({
  species,
  id,
  copy,
  vocab,
}: {
  species: string;
  id: string;
  copy: SpeciesCopy;
  vocab: FeatureVocab | null;
}) {
  const router = useRouter();
  const t = copy.result;
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [features, setFeatures] = useState<FeaturesJSON | null>(null);
  const [lore, setLore] = useState<LoreResult | null>(null);
  const [recognizing, setRecognizing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [stream, dispatch] = useReducer(reduceStream, INITIAL_STREAM);
  const abortRef = useRef<AbortController | null>(null);
  const uploadedRef = useRef(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteMsg, setDeleteMsg] = useState<string | null>(null);

  // ---- 识别：输入页暂存了照片、记录里还没有识别结果时，自动上传一次 ----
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

  // ---- 取记录 ----
  const fetchRecord = useCallback(async () => {
    setLoad({ kind: "loading" });
    try {
      const record = await getRecord(species, id);
      setFeatures(record.features);
      setLore(record.lore);
      if (record.reading) dispatch({ type: "restore", reading: record.reading });
      setLoad({ kind: "ready", record });
      // 输入页暂存了照片、记录里还没有识别结果：自动上传识别一次
      const photo = peekPhoto(id);
      if (photo && !record.features && !uploadedRef.current) {
        uploadedRef.current = true;
        void recognize(photo);
      }
    } catch (err) {
      if (err instanceof ApiError && (err.code === "not_found" || err.status === 404)) setLoad({ kind: "missing" });
      else setLoad({ kind: "failed", message: errorMessage(err) });
    }
  }, [species, id, recognize]);

  useEffect(() => {
    // 首次渲染后取记录；fetchRecord 内部的 setState 发生在异步之后
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 加载态是这次取数的一部分
    void fetchRecord();
    return () => abortRef.current?.abort();
  }, [fetchRecord]);

  // ---- 手改特征 ----
  async function saveFeatures(selections: Selection[]): Promise<string | null> {
    try {
      const res = await putFeatures(species, id, selections);
      setFeatures(res.features);
      setLore(res.lore);
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  }

  // ---- 生成解读 ----
  async function generate() {
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;
    dispatch({ type: "start" });
    // 点完按钮，把解读那一块带到眼前：手机上按钮在屏幕下半，文字出来的地方不该在视野外
    requestAnimationFrame(() => {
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

  // ---- 删除 ----
  async function remove() {
    const token = getDeleteToken(id);
    if (!token) {
      setDeleteMsg(t.actions.noToken);
      setConfirmDelete(false);
      return;
    }
    setDeleting(true);
    setDeleteMsg(null);
    try {
      await deleteReading(species, id, token);
      forgetReading(id);
      dropPhoto(id);
      router.push("/");
    } catch (err) {
      setDeleting(false);
      setDeleteMsg(fill(t.actions.deleteFailed, { message: errorMessage(err) }));
    }
  }

  // ---- 渲染 ----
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

  const { record } = load;
  const streaming = stream.phase === "streaming";
  const hasReading = stream.reading !== null;
  const showReading = streaming || hasReading || stream.phase === "error";
  const blockGenerate = recognizing || streaming;
  const loreCount = lore ? lore.hits.length : null;

  return (
    // 宽屏（lg 起）分两栏：左边盘面与流年流月（吸顶，见 globals.css 的 .result-aside），右边面相、解读、分享；窄屏就是一列，顺序不变。
    // wide-page 让 globals.css 把页头、正文、页脚一起放宽到同一个宽度
    <div className="wide-page grid gap-6 pt-6 lg:grid-cols-[5fr_6fr] lg:gap-x-10">
      <header className="reveal lg:col-span-2">
        <h1 className="font-kai text-4xl tracking-[0.1em] text-paper">{fill(t.title, { name: record.input.name })}</h1>
      </header>

      <ResultAside labelledBy="chart-title flow-title">
        <div className="reveal" style={stagger(1)}>
          <ChartPanel chart={record.chart} copy={t.chart} />
        </div>
        <div className="reveal" style={stagger(2)}>
          <FlowCards chart={record.chart} copy={t.flow} />
        </div>
      </ResultAside>

      <div className="min-w-0 space-y-6">
        <div className="reveal" style={stagger(3)}>
          <FeaturePanel
            copy={t.features}
            photoCopy={copy.input.photo}
            photoErrors={copy.input.photoErrors}
            features={features}
            recognizing={recognizing}
            uploadError={uploadError}
            vocab={vocab}
            loreCount={loreCount}
            busy={streaming}
            onUpload={(p) => void recognize(p)}
            onSave={saveFeatures}
          />
        </div>

        <Card id="reading" title={t.reading.title} className="reveal" style={stagger(4)}>
          {!hasReading && !streaming && (
            <>
              <p className="text-sm leading-7 text-paper-dim">{t.reading.hint}</p>
              <Button className="mt-5 w-full" loading={streaming} disabled={blockGenerate} onClick={() => void generate()}>
                {t.reading.generate}
              </Button>
              {recognizing && <p className="mt-2 text-center text-sm text-paper-dim">{t.reading.waitFeatures}</p>}
            </>
          )}
          {streaming && <InkLoader label={t.reading.generating} className="mb-5" />}
          <p role="status" className="sr-only">
            {streaming ? t.reading.streaming : stream.phase === "done" ? t.reading.done : ""}
          </p>

          {showReading && <ReadingView state={stream} copy={t.reading} entryHref={(id) => `/${species}/lore/${id}`} />}

          {stream.phase === "error" && stream.error && (
            <div className="mt-5">
              <Notice tone="error">{fill(t.reading.failed, { message: stream.error.message })}</Notice>
              <Button variant="secondary" className="mt-4" onClick={() => void generate()}>
                {t.retry}
              </Button>
            </div>
          )}
        </Card>

        <ShareSlot title={t.actions.share}>
          {stream.phase === "done" && stream.reading ? (
            // 照片只在浏览器内存里（photo/store），分享面板在本页合成带照片的版本，不上传；没有照片就是剪影版
            <ShareCardPanel species={species} id={id} photo={peekPhoto(id)?.blob ?? null} labels={t.share} />
          ) : null}
        </ShareSlot>
      </div>

      <footer className="flex flex-col gap-3 border-t border-(--color-line) pt-6 lg:col-span-2">
        <div className="flex flex-wrap items-center gap-3">
          <Link href={`/${species}`} className="btn btn-secondary">
            {t.actions.again}
          </Link>
          {!confirmDelete && (
            <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
              {t.actions.delete}
            </Button>
          )}
        </div>
        {confirmDelete && (
          <div role="alertdialog" aria-label={t.actions.delete} className="rounded-sm border border-cinnabar-text bg-ink-3 p-4">
            <p className="leading-7">{t.actions.deleteConfirm}</p>
            <div className="mt-3 flex gap-3">
              <Button loading={deleting} onClick={() => void remove()} className="px-6!">
                {deleting ? t.actions.deleting : t.actions.deleteYes}
              </Button>
              <Button variant="ghost" onClick={() => setConfirmDelete(false)} disabled={deleting}>
                {t.actions.deleteNo}
              </Button>
            </div>
          </div>
        )}
        {deleteMsg && <Notice tone="error">{deleteMsg}</Notice>}
      </footer>
    </div>
  );
}
