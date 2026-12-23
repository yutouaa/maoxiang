"use client";

import { useCallback, useEffect, useState } from "react";
import type { SessionResponse } from "@/lib/auth/api-paths";
import { getSession } from "../account/client";
import { untilSettled } from "./settled";

export type Credits = SessionResponse["credits"];

/**
 * 点数余额：active 为真时向服务端问一次，refresh 再问一次并把新的返回。
 * 问不到（断网、出错）按「没开点数」处理：这里只是提示，扣不扣、够不够以服务端为准。
 */
export function useCredits(active = true): { credits: Credits; refresh: (signal?: AbortSignal) => Promise<Credits> } {
  const [credits, setCredits] = useState<Credits>(null);

  const refresh = useCallback(async (signal?: AbortSignal): Promise<Credits> => {
    try {
      const next = await untilSettled(async () => (await getSession(signal)).credits, signal);
      if (!signal?.aborted) setCredits(next);
      return next;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    const ctl = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- setState 在请求回来之后
    void refresh(ctl.signal);
    return () => ctl.abort();
  }, [active, refresh]);

  return { credits, refresh };
}
