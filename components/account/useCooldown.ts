"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * 倒计时（秒）：start(n) 从 n 开始往下数，数到 0 停。用结束时刻算而不是每次减一，
 * 标签页放到后台被浏览器降频后回来，数字仍然是对的。卸载时清掉定时器。
 */
export function useCooldown(): readonly [left: number, start: (seconds: number) => void] {
  const [left, setLeft] = useState(0);
  const timer = useRef<number | undefined>(undefined);

  const start = useCallback((seconds: number) => {
    window.clearInterval(timer.current);
    const end = Date.now() + seconds * 1000;
    setLeft(Math.max(0, Math.ceil(seconds)));
    timer.current = window.setInterval(() => {
      const rest = Math.ceil((end - Date.now()) / 1000);
      if (rest <= 0) {
        window.clearInterval(timer.current);
        setLeft(0);
      } else {
        setLeft(rest);
      }
    }, 500);
  }, []);

  useEffect(() => () => window.clearInterval(timer.current), []);
  return [left, start] as const;
}
