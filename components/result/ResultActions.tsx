"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useEffect, useId, useRef, useState } from "react";
import { deleteOwnedReading } from "../api/account";
import { deleteReading } from "../api/client";
import { forgetReading, getDeleteToken } from "../api/local";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import { dropPhoto } from "../photo/store";
import { Button, LinkButton } from "../ui/Button";
import Notice from "../ui/Notice";
import { errorMessage } from "./format";

type ActionsCopy = SpeciesCopy["result"]["actions"];

/**
 * 结果页底部：再测一只、删除（两步确认）。
 * 确认、删除中、失败提示这三个状态只在这里用，单独成组件，翻一下「删除」不会带着整张结果页重渲染；
 * 解读流式输出时属性不变，memo 直接跳过。
 * 键盘：点「删除」后焦点进确认框（落在「不删了」上，误按回车也不会删），Esc 或「不删了」把焦点还给「删除」。
 */
export default memo(function ResultActions({ species, id, copy, visitorCta, byAccount = false, className }: { species: string; id: string; copy: ActionsCopy; visitorCta?: string; byAccount?: boolean; className?: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const wasConfirming = useRef(false);
  const confirmId = useId();

  useEffect(() => {
    // 焦点跟着确认框走：Button 不转发 ref，按 data-action 找
    const focusAction = (name: "ask" | "cancel") => root.current?.querySelector<HTMLElement>(`[data-action="${name}"]`)?.focus();
    if (confirming) focusAction("cancel");
    else if (wasConfirming.current) focusAction("ask");
    wasConfirming.current = confirming;
  }, [confirming]);

  async function remove() {
    const token = getDeleteToken(id);
    if (!token && !byAccount) {
      setMessage(copy.noToken);
      setConfirming(false);
      return;
    }
    setDeleting(true);
    setMessage(null);
    try {
      if (token) await deleteReading(species, id, token);
      else await deleteOwnedReading(species, id);
      forgetReading(id);
      dropPhoto(id);
      router.push("/");
    } catch (err) {
      setDeleting(false);
      setMessage(fill(copy.deleteFailed, { message: errorMessage(err) }));
    }
  }

  // 访客没有可删的东西：只给一个「测测你家的」入口
  if (visitorCta) {
    return (
      <div className={`border-t border-(--color-line) pt-6 ${className ?? ""}`}>
        <LinkButton href={`/${species}`}>{visitorCta}</LinkButton>
      </div>
    );
  }

  return (
    <div ref={root} className={`flex flex-col gap-3 border-t border-(--color-line) pt-6 ${className ?? ""}`}>
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/${species}`} className="btn btn-secondary">
          {copy.again}
        </Link>
        {!confirming && (
          <Button variant="ghost" data-action="ask" onClick={() => setConfirming(true)}>
            {copy.delete}
          </Button>
        )}
      </div>
      {confirming && (
        <div
          role="alertdialog"
          aria-label={copy.delete}
          aria-describedby={confirmId}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !deleting) setConfirming(false);
          }}
          className="rounded-(--radius-control) border border-cinnabar-text/45 bg-ink-3 p-4"
        >
          <p id={confirmId} className="leading-7">
            {copy.deleteConfirm}
          </p>
          <div className="mt-3 flex gap-3">
            <Button loading={deleting} onClick={() => void remove()}>
              {deleting ? copy.deleting : copy.deleteYes}
            </Button>
            <Button variant="ghost" data-action="cancel" onClick={() => setConfirming(false)} disabled={deleting}>
              {copy.deleteNo}
            </Button>
          </div>
        </div>
      )}
      {message && <Notice tone="error">{message}</Notice>}
    </div>
  );
});
