import type { LoreReport } from "./types";

const REASON_LABEL: Record<string, string> = {
  site_hidden: "站内隐藏（site_hidden）",
  polarity_negative: "贬义（polarity=贬）",
  polarity_undecided: "无法判定（polarity=无法判定，LORE_SHOW_UNDECIDED 关）",
};

function table(rows: Record<string, { total: number; displayable: number }>): string[] {
  return Object.entries(rows).map(([k, v]) => `  ${k}：全部 ${v.total}，可展示 ${v.displayable}`);
}

/** 统计报告的纯文本形式。只有条数和原因，不含任何条目文字。 */
export function formatLoreReport(report: LoreReport): string {
  const lines: string[] = [];
  lines.push(`古籍加载报告（物种目录：${report.species}）`);
  lines.push(`数据文件：${report.files.map((f) => `${f.name} ${f.entries} 条`).join("；") || "无"}`);
  lines.push(`总数 ${report.total} 条，可展示 ${report.displayable} 条，过滤 ${report.filtered.total} 条`);
  lines.push(`展示配置：LORE_SHOW_UNDECIDED=${report.config.showUndecided ? "开" : "关"}`);
  lines.push("被过滤的原因（一条可有多个原因）：");
  for (const [reason, n] of Object.entries(report.filtered.byReason)) {
    lines.push(`  ${REASON_LABEL[reason] ?? reason}：${n}`);
  }
  lines.push(`  同时命中多个原因：${report.filtered.multiReason}`);
  lines.push("按书：");
  lines.push(...table(report.byBook));
  lines.push("按来源层级：");
  lines.push(...table(report.bySourceLayer));
  lines.push("按 polarity：");
  lines.push(...table(report.byPolarity));
  return lines.join("\n");
}
