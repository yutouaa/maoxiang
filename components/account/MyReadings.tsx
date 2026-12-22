"use client";

import Link from "next/link";
import { memo, useCallback, useEffect, useId, useRef, useState } from "react";
import { resultPath } from "@/lib/contracts/api-paths";
import { MAX_CLAIM_ITEMS, type ClaimItem, type ClaimResultItem, type ReadingSummary } from "@/lib/auth/api-paths";
import { ApiError } from "../api/errors";
import { forgetReading, listRemembered, type RememberedReading } from "../api/local";
import { Button, LinkButton } from "../ui/Button";
import Card from "../ui/Card";
import Chip from "../ui/Chip";
import Notice from "../ui/Notice";
import { skipClaims, skippedClaims } from "./claim-skip";
import { claimLocal, deleteMine, listMine } from "./client";
import { formatLocalDate, isClaimable } from "./format";

/** 页面从服务端拿到的物种信息：名称用于列表里标出每条属于哪位，入口用于空状态里直达输入页 */
export interface SpeciesEntry {
  id: string;
  label: string;
  enter: string;
}

const errText = (err: unknown) => (err instanceof ApiError ? err.message : "请稍后再试。");

/** 本机记着、但还不在我名下的匿名结果（形状不对的、已知在别人名下的不算，一次最多一批） */
function pendingLocal(mine: ReadingSummary[]): RememberedReading[] {
  const have = new Set(mine.map((m) => m.id));
  const skipped = skippedClaims();
  return listRemembered().filter((r) => !have.has(r.id) && !skipped.has(r.id) && isClaimable(r)).slice(0, MAX_CLAIM_ITEMS);
}

/** 认领结果的一句话小结 */
export function summarizeClaim(results: ClaimResultItem[]): string {
  const count = (o: ClaimResultItem["outcome"]) => results.filter((r) => r.outcome === o).length;
  const claimed = count("claimed") + count("already");
  const taken = count("taken");
  const gone = count("gone");
  const parts: string[] = [];
  if (claimed > 0) parts.push(`已把 ${claimed} 条结果收进账号`);
  if (taken > 0) parts.push(`${taken} 条已经在别的账号名下，没能收入`);
  if (gone > 0) parts.push(`${gone} 条已过期或已删除，本机不再记着`);
  return parts.length > 0 ? `${parts.join("；")}。` : "没有可收的结果。";
}

/**
 * 「我的结果」：列表、把本机记着的匿名结果收进账号、逐条删除（两步确认）。
 * 列表在进入时取一次；认领与删除之后在本地改列表，不整页重取。
 */
export default function MyReadings({ species }: { species: SpeciesEntry[] }) {
  const labelOf = useCallback((id: string) => species.find((s) => s.id === id)?.label ?? id, [species]);
  const [items, setItems] = useState<ReadingSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState<RememberedReading[]>([]);
  const [claiming, setClaiming] = useState(false);
  const [claimNote, setClaimNote] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const ctl = new AbortController();
    listMine(ctl.signal)
      .then((list) => {
        setItems(list);
        setPending(pendingLocal(list));
      })
      .catch((err) => {
        if (ctl.signal.aborted) return;
        setLoadError(errText(err));
      });
    return () => ctl.abort();
  }, [reloadKey]);

  async function claim() {
    const batch: ClaimItem[] = pending.map((r) => ({ species: r.species, id: r.id, deleteToken: r.deleteToken }));
    setClaiming(true);
    setClaimNote(null);
    try {
      const results = await claimLocal(batch);
      // 过期、已删的：本机留着也用不上，清掉。别人名下的只记下来不再提示，本机记录保留
      for (const r of results) if (r.outcome === "gone") forgetReading(r.id);
      skipClaims(results.filter((r) => r.outcome === "taken").map((r) => r.id));
      setClaimNote({ tone: "info", text: summarizeClaim(results) });
      const fresh = await listMine();
      setItems(fresh);
      setPending(pendingLocal(fresh));
    } catch (err) {
      setClaimNote({ tone: "error", text: errText(err) });
    } finally {
      setClaiming(false);
    }
  }

  const onRemoved = useCallback((id: string) => {
    forgetReading(id);
    setItems((cur) => (cur ? cur.filter((x) => x.id !== id) : cur));
    setPending((cur) => cur.filter((x) => x.id !== id));
    // 删掉的那一行没了，焦点落到列表标题上，键盘与读屏用户不会掉回页面顶部
    headingRef.current?.focus();
  }, []);

  return (
    <div className="space-y-6">
      {pending.length > 0 && (
        <Notice title="本机还有没收进账号的结果">
          <p>
            这台设备上记着 {pending.length} 条登录前生成的结果。收进账号后，换设备登录也能找回，不用再记住链接。
          </p>
          <Button className="mt-3" loading={claiming} onClick={() => void claim()} data-testid="claim-local">
            {claiming ? "收入中…" : "收进账号"}
          </Button>
        </Notice>
      )}
      {claimNote && <Notice tone={claimNote.tone}>{claimNote.text}</Notice>}

      <section aria-labelledby="my-readings-title">
        <h2 id="my-readings-title" ref={headingRef} tabIndex={-1} className="font-kai text-xl tracking-[0.15em] text-gold outline-none">
          我的结果
        </h2>
        {loadError ? (
          <div className="mt-4 space-y-3">
            <Notice tone="error">{loadError}</Notice>
            <Button
              variant="secondary"
              onClick={() => {
                setLoadError(null);
                setReloadKey((k) => k + 1);
              }}
            >
              重试
            </Button>
          </div>
        ) : items === null ? (
          <p className="mt-4 text-paper-dim" role="status">
            正在取结果…
          </p>
        ) : items.length === 0 ? (
          <Card className="mt-4" as="div">
            <p className="leading-8 text-paper-dim">账号名下还没有结果。生成之后会自动记在这里，保留期内都能回看。</p>
            <nav aria-label="开始" className="mt-4 flex flex-wrap gap-3">
              {species.map((s) => (
                <LinkButton key={s.id} href={`/${s.id}`}>
                  {s.enter}
                </LinkButton>
              ))}
            </nav>
          </Card>
        ) : (
          <ul className="mt-4 space-y-3" data-testid="my-readings">
            {items.map((item) => (
              <ReadingRow key={item.id} item={item} label={labelOf(item.species)} onRemoved={onRemoved} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** 一条结果：名字、物种、日期与状态，「查看」「删除」；删除在行内两步确认，焦点跟着确认框走 */
const ReadingRow = memo(function ReadingRow({ item, label, onRemoved }: { item: ReadingSummary; label: string; onRemoved: (id: string) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLLIElement>(null);
  const wasConfirming = useRef(false);
  const confirmId = useId();

  useEffect(() => {
    const focusAction = (name: "ask" | "cancel") => root.current?.querySelector<HTMLElement>(`[data-action="${name}"]`)?.focus();
    if (confirming) focusAction("cancel");
    else if (wasConfirming.current) focusAction("ask");
    wasConfirming.current = confirming;
  }, [confirming]);

  async function remove() {
    setDeleting(true);
    setError(null);
    try {
      await deleteMine(item.species, item.id);
      onRemoved(item.id);
    } catch (err) {
      // 已经不在了（过期清理、别处删过）也当删掉
      if (err instanceof ApiError && err.status === 404) {
        onRemoved(item.id);
        return;
      }
      setDeleting(false);
      setError(errText(err));
    }
  }

  return (
    <li ref={root} className="rounded-sm border border-(--color-line) bg-ink-2 p-4" data-testid="my-reading">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="font-kai text-lg tracking-[0.1em] text-paper">{item.name}</p>
        <Chip variant="tag" tone={item.status === "ready" ? "gold" : "plain"}>
          {item.status === "ready" ? "已解读" : "未生成解读"}
        </Chip>
      </div>
      <p className="mt-1 text-sm leading-7 text-paper-dim">
        {label} · {formatLocalDate(item.createdAt)}生成 · 保留至 {formatLocalDate(item.expiresAt)}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Link href={resultPath(item.species, item.id)} className="btn btn-secondary" aria-label={`查看「${item.name}」的结果`}>
          查看
        </Link>
        {!confirming && (
          <Button variant="ghost" data-action="ask" onClick={() => setConfirming(true)} aria-label={`删除「${item.name}」的结果`}>
            删除
          </Button>
        )}
      </div>
      {confirming && (
        <div
          role="alertdialog"
          aria-label={`删除「${item.name}」的结果`}
          aria-describedby={confirmId}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !deleting) setConfirming(false);
          }}
          className="mt-3 rounded-sm border border-cinnabar-text bg-ink-3 p-4"
        >
          <p id={confirmId} className="leading-7">
            删除后，这条结果和它的分享链接都会失效，无法恢复。
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Button loading={deleting} onClick={() => void remove()} className="shrink-0 px-6! whitespace-nowrap">
              {deleting ? "删除中…" : "确认删除"}
            </Button>
            <Button variant="ghost" data-action="cancel" className="shrink-0 whitespace-nowrap" onClick={() => setConfirming(false)} disabled={deleting}>
              不删了
            </Button>
          </div>
        </div>
      )}
      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}
    </li>
  );
});
