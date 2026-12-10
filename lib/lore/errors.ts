/** 古籍数据加载或校验失败。problems 逐条列出，message 只给前几条，错误信息一律中文。 */
export class LoreLoadError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    const head = problems.slice(0, 8).join("\n");
    const more = problems.length > 8 ? `\n……另有 ${problems.length - 8} 条` : "";
    super(`古籍数据校验失败，共 ${problems.length} 处：\n${head}${more}`);
    this.name = "LoreLoadError";
    this.problems = problems;
  }
}
