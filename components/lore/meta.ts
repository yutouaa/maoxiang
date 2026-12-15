import type { LoreEntry } from "@/lib/lore";
import { entryTitle } from "./load";

/** 描述里原文摘录的字数上限（搜索结果与分享预览里描述约显示 80 字上下） */
export const META_EXCERPT_MAX = 80;

/**
 * 原文的逐字截取：不超过上限就整段用；超出时取上限内最后一个标点之前的前缀（不改字、不拼接），
 * 末尾加省略号标明没写完。省略号是标记，不算原文。
 */
export function quoteExcerpt(quote: string, max = META_EXCERPT_MAX): string {
  const chars = [...quote];
  if (chars.length <= max) return quote;
  const head = chars.slice(0, max);
  const cut = head.findLastIndex((c) => "。；！？，、".includes(c));
  return `${head.slice(0, cut > 0 ? cut : max).join("")}…`;
}

/** 条目页的 title：条目标题加书名，如「喉珠腹镜（《猫苑》）」；站名后缀由根布局的 title 模板追加 */
export function entryPageTitle(e: LoreEntry): string {
  return `${entryTitle(e)}（《${e.book}》）`;
}

/** 条目页的 description：「《书名》门类条文：原文摘录」。书名、门类取自数据，没有名号的短条目也因此与 title 不同 */
export function entryPageDescription(e: LoreEntry): string {
  return `《${e.book}》${e.men}条文：${quoteExcerpt(e.quote)}`;
}
