/** 展示用的小格式化函数（纯函数，可单测） */
import { ApiError } from "../api/errors";

/** 接口错误的中文提示；不是 ApiError（比如代码里抛的）就给一句兜底 */
export const errorMessage = (err: unknown): string => (err instanceof ApiError ? err.message : "请稍后再试。");

/** 「2024-02-04T16:27:00+08:00」→「2月4日 16:27」；格式不对原样返回 */
export function formatTermTime(iso: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${Number(m[1])}月${Number(m[2])}日 ${m[3]}:${m[4]}`;
}

/** 「2026-12-07」→「2026 年 12 月 7 日」；格式不对原样返回 */
export function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[1]} 年 ${Number(m[2])} 月 ${Number(m[3])} 日`;
}

/** 把文本按「」切成片段：quoted 为 true 的是代码插入的古籍引文原文 */
export function splitQuotes(text: string): Array<{ text: string; quoted: boolean }> {
  const out: Array<{ text: string; quoted: boolean }> = [];
  let last = 0;
  for (const m of text.matchAll(/「([^」]*)」/g)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), quoted: false });
    out.push({ text: m[0], quoted: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), quoted: false });
  return out;
}
