import type { Clock } from "./types";

/**
 * 排盘一律按北京时间（Asia/Shanghai，UTC+8）。
 * 中国自 1991 年起不再实行夏令时，「现在」只会落在这之后，所以固定偏移即可，
 * 不依赖运行环境的时区设置，也不依赖 ICU 数据。
 */
const SHANGHAI_OFFSET_MS = 8 * 3600 * 1000;

export interface ShanghaiDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function toShanghai(date: Date): ShanghaiDateTime {
  const t = date.getTime();
  if (!Number.isFinite(t)) {
    throw new TypeError("clock.now() 返回了无效时间");
  }
  const s = new Date(t + SHANGHAI_OFFSET_MS);
  return {
    year: s.getUTCFullYear(),
    month: s.getUTCMonth() + 1,
    day: s.getUTCDate(),
    hour: s.getUTCHours(),
    minute: s.getUTCMinutes(),
    second: s.getUTCSeconds(),
  };
}

export function readNow(clock: Clock): ShanghaiDateTime {
  return toShanghai(clock.now());
}

/** 测试与回放用：永远返回同一时刻。 */
export function fixedClock(at: Date | string): Clock {
  const d = typeof at === "string" ? new Date(at) : new Date(at.getTime());
  return { now: () => new Date(d.getTime()) };
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

export function formatDate(y: number, m: number, d: number): string {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

/** 形如 2024-02-04T16:27:07+08:00 */
export function formatIso(t: ShanghaiDateTime): string {
  return `${formatDate(t.year, t.month, t.day)}T${pad(t.hour)}:${pad(t.minute)}:${pad(t.second)}+08:00`;
}
