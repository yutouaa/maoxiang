"use client";

import { useCallback, useEffect, useState } from "react";
import { CREDITS_PATH, READING_COST, readingsLeft, type CreditEntry, type CreditsResponse } from "@/lib/credits/rules";
import { request } from "../api/client";
import { ApiError } from "../api/errors";
import { untilSettled } from "../credits/settled";
import { askingCredits } from "../credits/store";
import { TOP_UP_NOTE } from "../credits/top-up";
import { Button } from "../ui/Button";
import Card from "../ui/Card";
import Notice from "../ui/Notice";
import { formatLocalDate } from "./format";

/** 明细里每一笔的说法 */
export function entryLabel({ kind, petName }: Pick<CreditEntry, "kind" | "petName">): string {
  const whose = petName ? `「${petName}」` : "";
  switch (kind) {
    case "signup":
      return "新账号赠送";
    case "purchase":
      return "充值";
    case "reading":
      return `${whose}生成解读`;
    case "refund":
      return `${whose}没写成，退回`;
    case "adjust":
      return "人工调整";
  }
}

const CARD_ID = "credits";

/** 账号页的「点数」：余额、还够几次、最近的明细。initial 是已经知道的余额，先画出来，不等明细 */
export default function CreditsCard({ initial }: { initial: number | null }) {
  const [data, setData] = useState<CreditsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      await untilSettled(async () => {
        const answered = askingCredits(); // 页头右上角的余额跟着这里变
        let next: CreditsResponse | undefined;
        try {
          const res = await request(CREDITS_PATH, { signal, cache: "no-store" });
          next = (await res.json()) as CreditsResponse;
        } finally {
          answered(next && { balance: next.balance, pending: next.pending });
        }
        if (!signal?.aborted) setData(next);
        return next;
      }, signal);
    } catch (err) {
      if (!signal?.aborted) setError(err instanceof ApiError ? err.message : "请稍后再试。");
    }
  }, []);

  useEffect(() => {
    const ctl = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- setState 都在请求回来之后
    void load(ctl.signal);
    return () => ctl.abort();
  }, [load]);

  // 从「看明细」过来：这张卡等登录状态回来才画，浏览器按 #credits 找的时候它还不在，自己滚过去，明细直接展开。
  // 这个组件只在浏览器里挂载，读地址不会有水合不一致
  const [wanted] = useState(() => window.location.hash === `#${CARD_ID}`);
  useEffect(() => {
    if (wanted) document.getElementById(CARD_ID)?.scrollIntoView();
  }, [wanted]);

  const balance = data?.balance ?? initial;
  const left = readingsLeft(balance ?? 0);
  return (
    <Card title="点数" id={CARD_ID}>
      {error ? (
        <div className="space-y-3">
          <Notice tone="error">{error}</Notice>
          <Button
            variant="secondary"
            onClick={() => {
              setError(null);
              void load();
            }}
          >
            重试
          </Button>
        </div>
      ) : (
        <>
          {/* 余额还不知道（刚登录）时占住两行说明的高度，明细那一行始终占位：取回来时下面的「我的结果」不会被顶下去 */}
          <div className="min-h-[6.5rem] sm:min-h-20">
            {balance !== null && (
              <>
                <p className="font-song text-[2rem] leading-tight font-semibold tracking-[0.04em] text-paper" data-testid="credit-balance">
                  {balance} 点
                </p>
                <p className="mt-2 leading-7 text-paper-dim">
                  {left > 0 ? `还够解读 ${left} 次，` : "不够一次解读，"}每次用 {READING_COST} 点；没写成会自动退回，中途关掉的每天退一次。
                  {left === 0 && TOP_UP_NOTE}
                </p>
              </>
            )}
          </div>
          <div className="mt-2 min-h-11">
            {data && data.entries.length > 0 && (
              <details className="cite" open={wanted}>
                <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-gold">最近的明细</summary>
                <ul className="fade-rows text-sm leading-7" data-testid="credit-entries">
                  {data.entries.map((e) => (
                    <li key={e.id} className="flex items-baseline gap-4 py-2">
                      <span className="min-w-0 flex-1 break-words text-paper">
                        {entryLabel(e)}
                        <span className="block text-paper-dim">{formatLocalDate(e.at)}</span>
                      </span>
                      <span className="shrink-0 text-paper tabular-nums">
                        {e.delta > 0 ? "+" : "−"}
                        {Math.abs(e.delta)}
                      </span>
                      <span className="w-16 shrink-0 text-right text-paper-dim tabular-nums">余 {e.balanceAfter}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </>
      )}
    </Card>
  );
}
