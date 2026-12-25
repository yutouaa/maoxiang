"use client";

import { useEffect, useState } from "react";
import type { AccountUser } from "@/lib/auth/api-paths";
import { ApiError } from "../api/errors";
import { Button, LinkButton } from "../ui/Button";
import Card from "../ui/Card";
import InkLoader from "../ui/InkLoader";
import Notice from "../ui/Notice";
import { getSession } from "./client";
import LoginForm from "./LoginForm";
import type { SpeciesEntry } from "./MyReadings";
import SignedIn from "./SignedIn";

type State =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | { kind: "disabled" }
  | { kind: "out"; note?: string }
  | { kind: "in"; user: AccountUser; balance: number | null };

/**
 * 账号页的主体：进来先问一次当前登录状态，再分四种画面——还在取、取失败（可重试）、账号功能没开、未登录（登录表单）、已登录。
 * 登录状态只信服务端（会话在 HttpOnly 的 cookie 里，页面读不到），所以每次进来都问一次。
 */
export default function AccountView({ species }: { species: SpeciesEntry[] }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  /** 开没开点数：没登录时服务端也会说，登录后不用再问 */
  const [creditsOn, setCreditsOn] = useState(false);

  useEffect(() => {
    const ctl = new AbortController();
    getSession(ctl.signal)
      .then((s) => {
        setCreditsOn(!!s.credits);
        if (!s.enabled) setState({ kind: "disabled" });
        else setState(s.user ? { kind: "in", user: s.user, balance: s.credits?.balance ?? null } : { kind: "out" });
      })
      .catch((err) => {
        if (ctl.signal.aborted) return;
        setState({ kind: "failed", message: err instanceof ApiError ? err.message : "请稍后再试。" });
      });
    return () => ctl.abort();
  }, [attempt]);

  switch (state.kind) {
    case "loading":
      // 占住未登录时登录卡的高度（实测：320 宽 19.8rem，360 到 399 宽 18.3rem，再宽 16.6rem）：会话回来换成登录卡时页脚不再被顶下去（CLS 0.05~0.06 -> 0）。
      // 只在这一个分支预留：「账号功能未开放」「请求失败」比登录卡矮，预留在外层 section 上会让这两态多出一截空白
      return (
        <div className="min-h-[19.85rem] xs:min-h-[18.25rem] min-[25rem]:min-h-[16.65rem]">
          <InkLoader label="正在确认登录状态" className="py-6" />
        </div>
      );
    case "failed":
      return (
        <div className="space-y-3">
          <Notice tone="error">{state.message}</Notice>
          <Button
            variant="secondary"
            onClick={() => {
              setState({ kind: "loading" });
              setAttempt((n) => n + 1);
            }}
          >
            重试
          </Button>
        </div>
      );
    case "disabled":
      return (
        <div className="space-y-4">
          <Notice>账号功能暂未开放。不登录也可以照常使用，结果会记在这台设备上。</Notice>
          <nav aria-label="开始" className="flex flex-wrap gap-3">
            {species.map((s) => (
              <LinkButton key={s.id} href={`/${s.id}`}>
                {s.enter}
              </LinkButton>
            ))}
          </nav>
        </div>
      );
    case "out":
      return (
        <Card as="div" className="space-y-6">
          {state.note && <Notice>{state.note}</Notice>}
          <LoginForm onSignedIn={(user) => setState({ kind: "in", user, balance: null })} />
        </Card>
      );
    case "in":
      return <SignedIn user={state.user} species={species} creditsOn={creditsOn} balance={state.balance} onSignedOut={(note) => setState({ kind: "out", note })} />;
  }
}
