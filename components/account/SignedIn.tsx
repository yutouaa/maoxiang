"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { AccountUser } from "@/lib/auth/api-paths";
import { ApiError } from "../api/errors";
import { Button } from "../ui/Button";
import Card from "../ui/Card";
import Notice from "../ui/Notice";
import { deleteAccount, signOut } from "./client";
import CreditsCard from "./CreditsCard";
import { formatLocalDate } from "./format";
import MyReadings, { type SpeciesEntry } from "./MyReadings";

const errText = (err: unknown) => (err instanceof ApiError ? err.message : "请稍后再试。");

/**
 * 已登录：账号信息、退出登录、注销账号（两步确认），下面是点数与「我的结果」。
 * 注销会连名下所有结果一起删，确认框里写明；焦点跟着确认框走，与结果页删除同一套做法。
 */
export default function SignedIn({
  user,
  species,
  creditsOn,
  balance,
  onSignedOut,
}: {
  user: AccountUser;
  species: SpeciesEntry[];
  creditsOn: boolean;
  /** 问登录状态时顺带知道的余额；刚登录的还不知道，为 null */
  balance: number | null;
  onSignedOut: (note: string) => void;
}) {
  const [busy, setBusy] = useState<"out" | "delete" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const wasConfirming = useRef(false);
  const confirmId = useId();

  useEffect(() => {
    const focusAction = (name: "ask" | "cancel") => root.current?.querySelector<HTMLElement>(`[data-action="${name}"]`)?.focus();
    if (confirming) focusAction("cancel");
    else if (wasConfirming.current) focusAction("ask");
    wasConfirming.current = confirming;
  }, [confirming]);

  async function leave() {
    setBusy("out");
    setError(null);
    try {
      await signOut();
      onSignedOut("已退出登录。");
    } catch (err) {
      setBusy(null);
      setError(errText(err));
    }
  }

  async function removeAccount() {
    setBusy("delete");
    setError(null);
    try {
      await deleteAccount();
      onSignedOut("账号已注销，名下的结果也都删除了。");
    } catch (err) {
      setBusy(null);
      setError(errText(err));
    }
  }

  return (
    <div className="space-y-8">
      <div ref={root}>
        <Card as="div" className="space-y-4">
          <div>
            <p className="text-sm tracking-[0.1em] text-paper-dim">当前账号</p>
            <p className="font-song mt-1 text-[2rem] leading-tight font-semibold tracking-[0.04em] text-paper" data-testid="account-phone">
              {user.phoneMasked}
            </p>
            <p className="mt-1 text-sm text-paper-dim">{formatLocalDate(user.createdAt)}注册</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" loading={busy === "out"} disabled={busy === "delete"} onClick={() => void leave()}>
              {busy === "out" ? "退出中…" : "退出登录"}
            </Button>
            {!confirming && (
              <Button variant="ghost" data-action="ask" disabled={busy !== null} onClick={() => setConfirming(true)}>
                注销账号
              </Button>
            )}
          </div>
          {confirming && (
            <div
              role="alertdialog"
              aria-label="注销账号"
              aria-describedby={confirmId}
              onKeyDown={(e) => {
                if (e.key === "Escape" && busy === null) setConfirming(false);
              }}
              className="rounded-(--radius-control) bg-(--wash-alert) p-4"
            >
              <p id={confirmId} className="leading-7">
                {creditsOn
                  ? "注销后，这个账号、名下所有结果和剩下的点数都会被删除，无法恢复；同一个手机号再登录不会再送点数。确定要注销吗？"
                  : "注销后，这个账号和名下所有结果都会被删除，无法恢复。确定要注销吗？"}
              </p>
              <div className="mt-3 flex flex-wrap gap-3">
                <Button loading={busy === "delete"} onClick={() => void removeAccount()} className="shrink-0 px-6! whitespace-nowrap">
                  {busy === "delete" ? "注销中…" : "确认注销"}
                </Button>
                <Button variant="ghost" data-action="cancel" className="shrink-0 whitespace-nowrap" onClick={() => setConfirming(false)} disabled={busy !== null}>
                  不注销了
                </Button>
              </div>
            </div>
          )}
          {error && <Notice tone="error">{error}</Notice>}
        </Card>
      </div>
      {creditsOn && <CreditsCard initial={balance} />}
      <MyReadings species={species} />
    </div>
  );
}
