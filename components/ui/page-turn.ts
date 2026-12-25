/** 翻页的方向：next 往后展，back 往前收 */
export type Turn = "next" | "back";

/**
 * 点链接时往哪边翻：回到上级（路径是当前页的前缀，如 古籍条目 → 古籍总表 → 起盘页 → 首页）往前收，其余往后展。
 * 浏览器的后退、前进不看路径，看历史记录里的先后，见 PageTurn。
 */
export function turnBetween(from: string, to: string): Turn {
  const parent = to.endsWith("/") ? to : `${to}/`;
  return from.startsWith(parent) ? "back" : "next";
}
