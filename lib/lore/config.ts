import type { FilterReason, LoreConfig, LorePolarity } from "./types";

const TRUTHY = new Set(["1", "true", "yes", "on"]);

/** 从环境变量读展示配置。LORE_SHOW_UNDECIDED 默认关。 */
export function readLoreConfig(env: Record<string, string | undefined> = process.env): LoreConfig {
  const raw = env.LORE_SHOW_UNDECIDED?.trim().toLowerCase();
  return { showUndecided: raw !== undefined && TRUTHY.has(raw) };
}

/**
 * 条目被挡在展示集之外的全部原因，空数组表示可以展示。
 * 规则（用户已定）：站内隐藏的、贬义的一律不展示；「无法判定」默认也不展示，配置项可放开。
 * 过滤只发生在加载层，数据文件本身保留全部条目。
 */
export function filterReasons(
  entry: { site_hidden?: boolean; polarity: LorePolarity },
  config: LoreConfig,
): FilterReason[] {
  const reasons: FilterReason[] = [];
  if (entry.site_hidden === true) reasons.push("site_hidden");
  if (entry.polarity === "贬") reasons.push("polarity_negative");
  if (entry.polarity === "无法判定" && !config.showUndecided) reasons.push("polarity_undecided");
  return reasons;
}
